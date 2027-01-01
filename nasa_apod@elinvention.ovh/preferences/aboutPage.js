/* exported AboutPage */
'use strict';

import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import GObject from 'gi://GObject';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';


export const AboutPage = GObject.registerClass({
    GTypeName: 'NasaApodMultiAboutPage',
}, class NasaApodAboutPage extends Adw.PreferencesPage {
    constructor(settings, image_path, version, url) {
        super({
            title: _('About'),
            icon_name: 'help-about-symbolic',
            name: 'AboutPage',
        });

        this._settings = settings;

        // NASA image
        const nasaImage = new Gtk.Image({
            file: image_path,
        });

        const statusPage = new Adw.StatusPage({
            title: 'NASA APOD Multi',
            description: _('Change your wallpaper with pictures from many sources'),
            paintable: nasaImage.get_paintable(),
        });

        // version
        const versionLabel = new Gtk.Label({
            label: `${_('version:')} ${version}`,
            justify: Gtk.Justification.CENTER,
            wrap: true,
            halign: Gtk.Align.CENTER,
        });

        // Links
        const gitHubLinkButton = new Gtk.LinkButton({
            label: _("Extension's GitHub Webpage"),
            receives_default: true,
            halign: Gtk.Align.CENTER,
            uri: url,
        });

        const originalLinkButton = new Gtk.LinkButton({
            label: _('Original extension'),
            receives_default: true,
            halign: Gtk.Align.CENTER,
            uri: 'https://github.com/Elinvention/gnome-shell-extension-nasa-apod',
        });

        // Credits
        const creditsLabel = new Gtk.Label({
            label: _('Modified version of NASA APOD Wallpaper Changer by {0}').replace('{0}', 'Elia Argentieri'),
            halign: Gtk.Align.CENTER,
            justify: Gtk.Justification.CENTER,
        });

        const licenseLabel = new Gtk.Label({
            label: _('<span size="small">This program comes with ABSOLUTELY NO WARRANTY.\n' +
                   'See the <a href="https://www.gnu.org/licenses/old-licenses/gpl-2.0.html">GNU General Public License, version 3 or later</a> for details</span>'),
            use_markup: true,
            justify: Gtk.Justification.CENTER,
            wrap: true,
            halign: Gtk.Align.CENTER,
        });

        const child = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 12,
            halign: Gtk.Align.CENTER,
        });
        child.append(versionLabel);
        child.append(gitHubLinkButton);
        child.append(originalLinkButton);
        child.append(creditsLabel);
        child.append(licenseLabel);

        statusPage.set_child(child);

        const aboutGroup = new Adw.PreferencesGroup();
        aboutGroup.add(statusPage);

        this.add(aboutGroup);
    }
});
