/* extension.js
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 2 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 *
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import St from 'gi://St';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

const REFRESH_INTERVAL = 2000; // 2 seconds

export default class ResourceMonitorExtension extends Extension {
    constructor(metadata) {
        super(metadata);
        this._indicator = null;
        this._timeout = null;
        this._cpuLabel = null;
        this._ramLabel = null;
        this._lastCpuTime = 0;
        this._lastCpuIdle = 0;
    }

    enable() {
        console.log('Resource Monitor Extension enabled');

        // Create the panel button
        this._indicator = new PanelMenu.Button(0.0, this.metadata.name, false);

        // Create main container with horizontal layout and dark background
        const box = new St.BoxLayout({
            style_class: 'panel-status-menu-box',
            style: 'background-color: rgba(0, 0, 0, 0.8); border-radius: 6px; padding: 4px 8px; margin: 2px;'
        });

        // CPU icon and label
        const cpuIcon = new St.Icon({
            gicon: Gio.icon_new_for_string(`${this.path}/cpu.svg`),
            style_class: 'system-status-icon',
            style: 'color: white;',
            icon_size: 16
        });

        this._cpuLabel = new St.Label({
            text: 'CPU: 0%',
            style: 'color: white; margin-right: 6px;'
        });

        // RAM icon and label  
        const ramIcon = new St.Icon({
            gicon: Gio.icon_new_for_string(`${this.path}/ram.svg`),
            style_class: 'system-status-icon',
            style: 'color: white;',
            icon_size: 16
        });

        this._ramLabel = new St.Label({
            text: 'RAM: 0%',
            style: 'color: white;'
        });

        // Add elements to the box
        box.add_child(cpuIcon);
        box.add_child(this._cpuLabel);
        box.add_child(ramIcon);
        box.add_child(this._ramLabel);

        this._indicator.add_child(box);

        // Create popup menu with detailed info
        this._createPopupMenu();

        // Add to panel
        Main.panel.addToStatusArea('resource-monitor', this._indicator, 1, 'right');

        // Start monitoring
        this._updateStats();
        this._timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, REFRESH_INTERVAL, () => {
            this._updateStats();
            return GLib.SOURCE_CONTINUE;
        });
    }

    disable() {
        console.log('Resource Monitor Extension disabled');

        if (this._timeout) {
            GLib.source_remove(this._timeout);
            this._timeout = null;
        }

        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }

        this._cpuLabel = null;
        this._ramLabel = null;
    }

    _createPopupMenu() {
        // Add a separator and detailed info section
        this._indicator.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        const detailsSection = new PopupMenu.PopupMenuSection();

        this._cpuDetailItem = new PopupMenu.PopupMenuItem('CPU Usage: 0%', {
            reactive: false
        });

        this._ramDetailItem = new PopupMenu.PopupMenuItem('RAM Usage: 0% (0 GB / 0 GB)', {
            reactive: false
        });

        detailsSection.addMenuItem(this._cpuDetailItem);
        detailsSection.addMenuItem(this._ramDetailItem);

        this._indicator.menu.addMenuItem(detailsSection);
    }

    _updateStats() {
        this._updateCPUUsage();
        this._updateRAMUsage();
    }

    _updateCPUUsage() {
        try {
            // Read /proc/stat to get CPU usage
            const [success, contents] = GLib.file_get_contents('/proc/stat');
            if (!success) return;

            const lines = new TextDecoder().decode(contents).split('\n');
            const cpuLine = lines[0]; // First line contains overall CPU stats

            if (!cpuLine.startsWith('cpu ')) return;

            const values = cpuLine.split(/\s+/).slice(1).map(Number);
            const [user, nice, system, idle, iowait, irq, softirq] = values;

            const totalTime = user + nice + system + idle + iowait + irq + softirq;
            const idleTime = idle + iowait;

            if (this._lastCpuTime > 0) {
                const totalDiff = totalTime - this._lastCpuTime;
                const idleDiff = idleTime - this._lastCpuIdle;

                if (totalDiff > 0) {
                    const cpuUsage = Math.round(((totalDiff - idleDiff) / totalDiff) * 100);
                    this._cpuLabel.text = `${cpuUsage}%`;
                    this._cpuDetailItem.label.text = `CPU Usage: ${cpuUsage}%`;

                    // Color coding for CPU with white as base
                    if (cpuUsage > 80) {
                        this._cpuLabel.style = 'color: #ff6b6b; margin-right: 6px;';
                    } else if (cpuUsage > 60) {
                        this._cpuLabel.style = 'color: #ffa500; margin-right: 6px;';
                    } else {
                        this._cpuLabel.style = 'color: white; margin-right: 6px;';
                    }
                }
            }

            this._lastCpuTime = totalTime;
            this._lastCpuIdle = idleTime;

        } catch (e) {
            console.error(`Error reading CPU stats: ${e.message}`);
        }
    }

    _updateRAMUsage() {
        try {
            // Read /proc/meminfo to get memory usage
            const [success, contents] = GLib.file_get_contents('/proc/meminfo');
            if (!success) return;

            const lines = new TextDecoder().decode(contents).split('\n');
            let memTotal = 0, memAvailable = 0;

            for (const line of lines) {
                if (line.startsWith('MemTotal:')) {
                    memTotal = parseInt(line.split(/\s+/)[1]) * 1024; // Convert kB to bytes
                } else if (line.startsWith('MemAvailable:')) {
                    memAvailable = parseInt(line.split(/\s+/)[1]) * 1024; // Convert kB to bytes
                }
            }

            if (memTotal > 0) {
                const memUsed = memTotal - memAvailable;
                const ramUsage = Math.round((memUsed / memTotal) * 100);

                // this._ramLabel.text = `RAM: ${ramUsage}%`;

                // Convert to GB for detailed view
                const totalGB = (memTotal / (1024 * 1024 * 1024)).toFixed(1);
                const usedGB = (memUsed / (1024 * 1024 * 1024)).toFixed(1);
                this._ramLabel.text = `${usedGB}G/${totalGB}G`;

                this._ramDetailItem.label.text = `RAM Usage: ${ramUsage}% (${usedGB} GB / ${totalGB} GB)`;

                // Color coding for RAM with white as base
                if (ramUsage > 80) {
                    this._ramLabel.style = 'color: #ff6b6b;';
                } else if (ramUsage > 60) {
                    this._ramLabel.style = 'color: #ffa500;';
                } else {
                    this._ramLabel.style = 'color: white;';
                }
            }

        } catch (e) {
            console.error(`Error reading RAM stats: ${e.message}`);
        }
    }
}
