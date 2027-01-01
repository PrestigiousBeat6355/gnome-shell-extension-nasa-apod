/* exported SourcesPage */
'use strict';

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import * as Sources from '../sources/index.js';


const MODES = ['random', 'sequence'];
const WIDTHS = [0, 1280, 1920, 2560, 3840];


/**
 * @param {string} icon_name Name of the icon
 * @param {string} tooltip_text Name of the button, also read by screen readers
 * @param {Function} callback What to do on click
 * @returns {Gtk.Button} A flat button for a row
 */
function buildRowButton(icon_name, tooltip_text, callback) {
    const button = new Gtk.Button({
        icon_name,
        tooltip_text,
        valign: Gtk.Align.CENTER,
        css_classes: ['flat'],
    });
    button.connect('clicked', callback);
    return button;
}


export const SourcesPage = GObject.registerClass({
    GTypeName: 'NasaApodMultiSourcesPage',
}, class NasaApodMultiSourcesPage extends Adw.PreferencesPage {
    constructor(settings) {
        super({
            title: _('Sources'),
            icon_name: 'image-x-generic-symbolic',
            name: 'SourcesPage',
        });
        this._settings = settings;

        this._addSourcesGroup();
        this._addOwnSourcesGroup();
        this._addChangeGroup();
        this._addFilterGroup();
    }

    _addSourcesGroup() {
        const group = new Adw.PreferencesGroup({
            title: _('Sources of pictures'),
            description: _('Turn on the sources you like and use the arrows to sort them'),
        });
        this.add(group);

        this._sourceRows = {};
        for (const id of Object.keys(Sources.SOURCES))
            this._sourceRows[id] = this._buildSourceRow(id);

        const update = () => {
            const order = Sources.getOrder(this._settings);
            const focus = this.get_root()?.get_focus();
            for (const {row} of Object.values(this._sourceRows)) {
                if (row.get_parent())
                    group.remove(row);
            }
            order.forEach((id, i) => {
                const {row, up, down} = this._sourceRows[id];
                group.add(row);
                up.sensitive = i > 0;
                down.sensitive = i < order.length - 1;
                row.subtitle = Sources.isConfigured(this._settings, id) ? '' : _('Not used until you set it below');
            });
            // Moving a row makes it lose the keyboard focus
            focus?.grab_focus();
        };
        update();
        for (const key of ['source-order', 'local-folder', 'custom-json-url'])
            this._settings.connect(`changed::${key}`, update);
    }

    _buildSourceRow(id) {
        const row = new Adw.SwitchRow({
            title: Sources.SOURCES[id].label(_),
            active: this._settings.get_strv('enabled-sources').includes(id),
        });
        const up = buildRowButton('go-up-symbolic', _('Move up'), () => this._move(id, -1));
        const down = buildRowButton('go-down-symbolic', _('Move down'), () => this._move(id, 1));
        row.add_prefix(down);
        row.add_prefix(up);

        row.connect('notify::active', () => {
            const others = this._settings.get_strv('enabled-sources').filter(other => other !== id);
            this._settings.set_strv('enabled-sources', row.active ? [...others, id] : others);
        });
        return {row, up, down};
    }

    _move(id, offset) {
        const order = Sources.getOrder(this._settings);
        const i = order.indexOf(id);
        order.splice(i, 1);
        order.splice(i + offset, 0, id);
        this._settings.set_strv('source-order', order);
    }

    _addOwnSourcesGroup() {
        const group = new Adw.PreferencesGroup({
            title: _('My own pictures'),
        });
        this.add(group);

        // Folder
        const folderRow = new Adw.ActionRow({
            title: _('My folder'),
        });
        const clearButton = buildRowButton('edit-clear-symbolic', _('Forget this folder'),
            () => this._settings.reset('local-folder'));
        const chooseButton = new Gtk.Button({
            label: _('Choose…'),
            valign: Gtk.Align.CENTER,
        });
        chooseButton.connect('clicked', () => this._chooseFolder());
        folderRow.add_suffix(clearButton);
        folderRow.add_suffix(chooseButton);
        folderRow.set_activatable_widget(chooseButton);
        group.add(folderRow);

        const updateFolder = () => {
            const folder = this._settings.get_string('local-folder');
            folderRow.subtitle = GLib.markup_escape_text(folder || _('The files in it are never changed or deleted'), -1);
            clearButton.visible = folder !== '';
        };
        updateFolder();
        this._settings.connect('changed::local-folder', updateFolder);

        // JSON
        const jsonRow = new Adw.EntryRow({
            title: _('Address of a JSON list of pictures (https://…)'),
            text: this._settings.get_string('custom-json-url'),
            input_purpose: Gtk.InputPurpose.URL,
            show_apply_button: true,
        });
        jsonRow.connect('changed', () => jsonRow.remove_css_class('error'));
        jsonRow.connect('apply', () => {
            const address = jsonRow.text.trim();
            if (address === '' || /^(https?:\/\/[^\s/]|file:\/\/\/)\S*$/i.test(address))
                this._settings.set_string('custom-json-url', address);
            else
                jsonRow.add_css_class('error');
        });
        group.add(jsonRow);
    }

    _chooseFolder() {
        const dialog = new Gtk.FileDialog({
            title: _('Choose the folder with your pictures'),
            modal: true,
        });
        const current = this._settings.get_string('local-folder') ||
            GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES);
        if (current)
            dialog.initial_folder = Gio.File.new_for_path(current);
        dialog.select_folder(this.get_root(), null, (_dialog, result) => {
            try {
                const path = _dialog.select_folder_finish(result).get_path();
                if (path)
                    this._settings.set_string('local-folder', path);
            } catch (e) {
                // Closing the dialog is not an error
                if (!e.matches(Gtk.DialogError, Gtk.DialogError.DISMISSED))
                    console.error(e);
            }
        });
    }

    _addChangeGroup() {
        const group = new Adw.PreferencesGroup({
            title: _('Change of picture'),
        });
        this.add(group);

        const modeRow = new Adw.ComboRow({
            title: _('Next source'),
            model: Gtk.StringList.new([_('Random'), _('One after the other')]),
            selected: MODES.indexOf(this._settings.get_string('source-mode')),
        });
        const updateMode = () => {
            modeRow.subtitle = MODES[modeRow.selected] === 'random'
                ? _('If the chosen source has nothing suitable, the others are tried in the order above')
                : _('The sources are used in the order above');
        };
        updateMode();
        modeRow.connect('notify::selected', () => {
            this._settings.set_string('source-mode', MODES[modeRow.selected]);
            updateMode();
        });
        group.add(modeRow);

        const hoursRow = Adw.SpinRow.new_with_range(1, 168, 1);
        hoursRow.title = _('Hours between two pictures');
        this._settings.bind('refresh-hours', hoursRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        group.add(hoursRow);
    }

    _addFilterGroup() {
        const group = new Adw.PreferencesGroup({
            title: _('Shape and size'),
            description: _('Pictures that are not suitable are skipped'),
        });
        this.add(group);

        const landscapeRow = new Adw.SwitchRow({
            title: _('Only landscape pictures'),
            subtitle: _('Skip the pictures that are taller than wide'),
        });
        this._settings.bind('landscape-only', landscapeRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(landscapeRow);

        // Keep a value set by hand with gsettings
        const current = this._settings.get_int('min-width');
        const widths = WIDTHS.includes(current) ? WIDTHS : [...WIDTHS, current].sort((a, b) => a - b);
        const widthRow = new Adw.ComboRow({
            title: _('Minimum width'),
            subtitle: _('Ignored for the low resolution versions chosen in the Network page'),
            model: Gtk.StringList.new(widths.map(width => width === 0
                ? _('Any')
                : _('{0} pixels').replace('{0}', width))),
            selected: widths.indexOf(current),
        });
        widthRow.connect('notify::selected', () => {
            this._settings.set_int('min-width', widths[widthRow.selected]);
        });
        group.add(widthRow);
    }
});
