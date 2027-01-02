'use strict';

import St from 'gi://St';
import Soup from 'gi://Soup';
import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {Extension, gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Util from 'resource:///org/gnome/shell/misc/util.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import * as Notifications from './utils/notifications.js';
import Timer from './utils/timer.js';
import * as Library from './utils/library.js';
import * as Picker from './utils/picker.js';
import * as Utils from './utils/utils.js';
import * as Sources from './sources/index.js';
import {IMAGE_EXTENSIONS, limit_picture} from './sources/common.js';


const IndicatorName = 'NasaApodMultiIndicator';
const TICK_SECONDS = 600;
const RETRY_RATE_LIMIT_SECONDS = 60 * 30;
const RETRY_NETWORK_UNAVAILABLE = 60;
const RETRY_NETWORK_ERROR = 600;
const RETRY_METERED = 60 * 30;
// How many pictures of a source to download and refuse before trying another one
const MAX_REFUSED_DOWNLOADS = 3;
const MAX_PICTURE_BYTES = 100 * 1024 * 1024;
const MAX_SEEN = 300;
const MAX_REFUSED = 300;


/**
 * @param {string} url An URL to open on the default browser
 */
function xdg_open(url) {
    Utils.ext_log(`xdg-open ${Utils.hide_secrets(url)}`);
    Util.spawn(['xdg-open', url]);
}

/**
 * @param {object} settings Gio.Settings object
 */
function open_wallpapers_folder(settings) {
    xdg_open(Utils.getDownloadFolder(settings));
}

/**
 * Error shown to the user as it is.
 */
class RefreshError extends Error {
    /**
     * @param {string} title Title of the notification
     * @param {string} message Text of the notification
     */
    constructor(title, message) {
        super(message);
        this.name = 'RefreshError';
        this.title = title;
    }
}

/**
 * @param {*} error Anything caught while using a source
 * @returns {string} Text to show to the user
 */
function describe_error(error) {
    if (Number.isInteger(error)) {
        if (error === 429)
            return _('Too many requests. Please try again later.');
        if (error < 100)
            return _('Network error');
        return _('HTTP status code {0}.').replace('{0}', error);
    }
    if (error instanceof SyntaxError)
        return _('The answer is not a JSON document.');
    return error.message || String(error);
}

/**
 * @param {object} picture Informations about a picture
 * @param {string} extension Extension of the file
 * @returns {string} YYYY-MM-DD-title (source).ext
 */
function make_file_name(picture, extension) {
    // eslint-disable-next-line no-control-regex
    const clean = text => text.replace(/[/\\:*?"<>|\u0000-\u001f]/g, '_').trim();
    let title = clean(picture.title);
    // File names can't be longer than 255 bytes
    title = [...title].slice(0, 180).join('');
    while (new TextEncoder().encode(title).length > 180)
        title = [...title].slice(0, -1).join('');
    return `${clean(picture.date)}-${title.trim()} (${picture.source}).${extension}`;
}

/**
 * @param {object} item A label object
 * @param {string} text Text to set on the label
 */
function set_text(item, text) {
    item.visible = Boolean(text);
    item.label.set_text(text);
}

const NasaApodMultiIndicator = GObject.registerClass({
    GTypeName: IndicatorName,
}, class NasaApodMultiIndicator extends PanelMenu.Button {
    _init(extension) {
        super._init(0.0, IndicatorName);
        this.extension = extension;
        this._settings = extension.getSettings();
        this._httpSession = extension._httpSession;

        this._cancellable = new Gio.Cancellable();

        this._networkErrorActions = [{'name': _('Retry'), 'fun': () => this._refreshButton()},
            {'name': _('Settings'), 'fun': () => extension.openPreferences()}];

        this.indicatorIcon = new St.Icon({style_class: 'system-status-icon'});
        this.indicatorIcon.gicon = Gio.icon_new_for_string(`${extension.path}/icons/saturn-symbolic.svg`);
        this.add_child(this.indicatorIcon);

        // Informations about the current picture (see sources/common.js) and its filename
        this.data = {};

        this._network_monitor = Gio.network_monitor_get_default();

        this._updatePending = false;
        this._lastAttempt = 0;
        this._nextRefresh = 0;

        // Indicator visibility
        this.visible = !this._settings.get_boolean('hide'); // set initial state
        this._hideChangedId = this._settings.connect('changed::hide', () => {
            this.visible = !this._settings.get_boolean('hide');
        });

        // Build the menu
        this.titleItem = new PopupMenu.PopupMenuItem(_('No title available'));
        this.titleItem.setSensitive(false);
        this.titleItem.remove_style_pseudo_class('insensitive');

        this.descItem = new PopupMenu.PopupMenuItem(_('No description available'));
        this.descItem.label.get_clutter_text().set_line_wrap(true);
        this.descItem.label.set_style('max-width: 400px;');
        this.descItem.setSensitive(false);
        this.descItem.remove_style_pseudo_class('insensitive');

        this.copyItem = new PopupMenu.PopupMenuItem(_('No copyright information available'));
        this.copyItem.setSensitive(false);
        this.copyItem.remove_style_pseudo_class('insensitive');

        this.webItem = new PopupMenu.PopupMenuItem('');
        this.webItem.connect('activate', () => xdg_open(this.data.website));

        this.refreshStatusItem = new PopupMenu.PopupMenuItem(_('No refresh scheduled'));
        this.refreshStatusItem.setSensitive(false);

        this.openWallpaperFolderItem = new PopupMenu.PopupMenuItem(_('Open Wallpaper Folder'));
        this.openWallpaperFolderItem.connect('activate', () => open_wallpapers_folder(this._settings));

        this.wallpaperItem = new PopupMenu.PopupMenuItem(_('Set Wallpaper'));
        this.wallpaperItem.connect('activate', this._setBackground.bind(this));

        this.refreshItem = new PopupMenu.PopupMenuItem(_('Refresh'));
        this.refreshItem.connect('activate', this._refreshButton.bind(this));

        this._settingsItem = new PopupMenu.PopupMenuItem(_('Settings'));
        this._settingsItem.connect('activate', () => extension.openPreferences());

        this.menu.addMenuItem(this.titleItem);
        this.menu.addMenuItem(this.descItem);
        this.menu.addMenuItem(this.copyItem);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this.menu.addMenuItem(this.webItem);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this.menu.addMenuItem(this.refreshStatusItem);
        this.menu.addMenuItem(this.refreshItem);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this.menu.addMenuItem(this.openWallpaperFolderItem);
        this.menu.addMenuItem(this.wallpaperItem);
        this.menu.addMenuItem(this._settingsItem);

        this._menuOpenStateChangedId = this.menu.connect('open-state-changed', (menu, isOpen) => {
            if (isOpen)
                this._updateMenuItems();
        });

        // Restore the current picture
        try {
            this.data = JSON.parse(this._settings.get_string('last-json') || '{}');
        } catch (e) {
            Utils.ext_log(`Error parsing stored JSON: ${e}`);
            this._settings.reset('last-json');
            this._settings.reset('last-refresh');
        }

        this._pinnedBackgroundChangedId = this._settings.connect('changed::pinned-background', this._pinnedBackground.bind(this));
        this._refreshHoursChangedId = this._settings.connect('changed::refresh-hours', () => {
            if (!this._updatePending && !this._isPinned())
                this._restartTimeout(Math.max(10, this._secondsToNextRefresh()));
        });

        if (this._isPinned()) {
            this._showPinned();
        } else {
            // Wait at least 60 seconds and up to 119 to prevent startup slowness
            this._restartTimeout(Math.max(60 + Math.floor(Math.random() * 60), this._secondsToNextRefresh()));
        }
    }

    _isPinned() {
        return this._settings.get_string('pinned-background') !== '';
    }

    _secondsToNextRefresh() {
        // If the clock was wrong when the last refresh was made, don't wait for it
        const elapsed = Math.max(0, (Date.now() - this._settings.get_uint64('last-refresh')) / 1000);
        return Math.floor(this._settings.get_int('refresh-hours') * 3600 - elapsed);
    }

    _secondsFromLastAttempt() {
        return (Date.now() - this._lastAttempt) / 1000;
    }

    /**
     * @param {boolean} [user_initiated] Whether the user asked for it
     * @returns {string[]} Ids of the sources that can be used right now
     */
    _getSources(user_initiated = true) {
        const online = this._network_monitor.get_network_available() &&
            (user_initiated || !this._network_monitor.get_network_metered() || this._settings.get_boolean('refresh-metered'));
        return Sources.getUsable(this._settings)
            .filter(id => online || !Sources.SOURCES[id].needsNetwork());
    }

    _updateMenuItems() {
        // refreshItem
        if (this._updatePending) {
            this.refreshItem.setSensitive(false);
            set_text(this.refreshItem, _('Refreshing...'));
        } else if (!this._network_monitor.get_network_available() && this._getSources().length === 0) {
            this.refreshItem.setSensitive(false);
            set_text(this.refreshItem, _('Network unavailable'));
        } else if (this._secondsFromLastAttempt() < 10) {
            this.refreshItem.setSensitive(false);
            set_text(this.refreshItem, _('Wait 10 seconds...'));
            new Timer(10, 'refresh label', this._updateMenuItems.bind(this));
        } else {
            this.refreshItem.setSensitive(true);
            let text = '';
            if (this._isPinned())
                text = _('Unpin and Refresh');
            else
                text = _('Refresh');
            if (this._network_monitor.get_network_metered())
                text += _(' (metered network)');
            set_text(this.refreshItem, text);
        }

        if (this._updatePending) {
            set_text(this.titleItem, '');
            set_text(this.descItem, '');
            set_text(this.copyItem, '');
        } else if (!('title' in this.data)) {
            set_text(this.titleItem, '');
            set_text(this.descItem, _('Here will be displayed an explanation of the current wallpaper. Please press refresh to get a new wallpaper along with the explanation.'));
            set_text(this.copyItem, '');
        } else {
            set_text(this.titleItem, `${this.data['title']} (${this.data['path'] ? this._sourceLabel() : this.data['date']})`);
            set_text(this.descItem, this.data['explanation'] ?? '');
            set_text(this.copyItem, this.data['credit'] ?? '');
        }
        set_text(this.webItem, this._updatePending ? '' : this._websiteLabel());
        this.wallpaperItem.setSensitive(!this._updatePending && 'filename' in this.data &&
            Gio.File.new_for_path(this.data['filename']).get_uri() !== Utils.getCurrentBackgroundUri());
    }

    _sourceLabel() {
        return Sources.SOURCES[this.data['source']]?.label(_) ?? '';
    }

    _websiteLabel() {
        return this.data['website'] ? _('Open website: {0}').replace('{0}', () => this._sourceLabel()) : '';
    }

    _setBackground() {
        if (!('filename' in this.data))
            return;
        Utils.setBackgroundBasedOnSettings(this._settings, this.data['filename']);
    }

    /**
     * @param {number} [seconds] Seconds to the next refresh, negative for never.
     * By default the time chosen by the user.
     */
    _restartTimeout(seconds = this._settings.get_int('refresh-hours') * 3600) {
        Timer.remove('update');
        if (seconds < 0) {
            this.refreshStatusItem.label.set_text(_('No refresh scheduled'));
            Utils.ext_log('Timeout removed');
            return;
        }
        // ensure the timeout is not fired too many times
        seconds = Math.max(seconds, 10);
        this._nextRefresh = Date.now() + seconds * 1000;
        if (seconds > 60) {
            const localTime = GLib.DateTime.new_now_local().add_seconds(seconds)
                .format(seconds > 24 * 3600 ? '%a %R' : '%R');
            this.refreshStatusItem.label.set_text(_('Next refresh: {0}').replace('{0}', localTime));
            Utils.ext_log(`Next check @ local time ${localTime}`);
        } else {
            this.refreshStatusItem.label.set_text(_('Next refresh in less than a minute'));
            Utils.ext_log('Next check in less than a minute');
        }
        this._tick();
    }

    /**
     * Timers stop while the computer sleeps, so the clock is checked from time to time.
     */
    _tick() {
        const seconds = Math.ceil((this._nextRefresh - Date.now()) / 1000);
        if (seconds > 0)
            new Timer(Math.min(seconds, TICK_SECONDS), 'update', () => this._tick());
        else
            this._refresh(false);
    }

    _notifyPicture() {
        if (!this._settings.get_boolean('notify'))
            return;
        const message = [this.data['explanation'], this.data['credit']].filter(Boolean).join('\n');
        const website = this.data['website'];
        const actions = website ? [{'name': this._websiteLabel(), 'fun': () => xdg_open(website)}] : [];
        Notifications.notify(this.data['title'], message, this._settings.get_boolean('transient'), actions);
    }

    _showPinned() {
        const folder = Utils.getDownloadFolder(this._settings);
        const pin = this._settings.get_string('pinned-background');
        const info = Utils.parse_path(pin);
        this.data = {
            'title': info.title,
            'date': info.date,
            ...Library.loadIndex(folder)[pin],
            'filename': folder + pin,
        };
        this._restartTimeout(-1);
    }

    _pinnedBackground() {
        if (this._isPinned()) {
            this._showPinned();
            this._setBackground();
        } else if (!this._updatePending) {
            this._restartTimeout(10);
        }
    }

    _refreshButton() {
        if (this._isPinned())
            this._settings.reset('pinned-background');
        this._refresh(true);
    }

    async _refresh(user_initiated = false) {
        if (this._updatePending) {
            Utils.ext_log('refresh: a previous refresh is still pending');
            return;
        }
        if (this._isPinned()) {
            this._restartTimeout(-1);
            return;
        }
        if (this._secondsFromLastAttempt() < 10) {
            Utils.ext_log('refresh: wait at least 10 seconds between each requests');
            this._restartTimeout(10);
            return;
        }

        const cancellable = this._cancellable;
        const sources = this._getSources(user_initiated);
        if (sources.length === 0 && Sources.getUsable(this._settings).length > 0) {
            if (this._network_monitor.get_network_available()) {
                Utils.ext_log('refresh: metered connection detected! Aborting refresh.');
                this._refreshDone(RETRY_METERED);
            } else {
                Utils.ext_log('refresh: network is not available');
                this._refreshDone(RETRY_NETWORK_UNAVAILABLE);
            }
            return;
        }

        this._updatePending = true;
        this._lastAttempt = Date.now();
        this.refreshStatusItem.label.set_text(_('Pending refresh'));

        let next;
        try {
            await this._changePicture(sources, cancellable);
            if (cancellable.is_cancelled())
                return;
            if (!this.data.path)
                this._notifyPicture();
        } catch (e) {
            if (cancellable.is_cancelled())
                return;
            Utils.ext_log(`refresh: ${e}`);
            next = e.retryAfter;
            Notifications.notifyError(e.title ?? _('Generic error'), e.message,
                this._networkErrorActions, user_initiated);
        }
        this._refreshDone(this._isPinned() ? -1 : next);
    }

    /**
     * Tries the sources one after the other until one gives a suitable picture.
     *
     * @param {string[]} usable Ids of the sources that can be used
     * @param {Gio.Cancellable} cancellable Cancelled when the extension is disabled
     */
    async _changePicture(usable, cancellable) {
        if (usable.length === 0) {
            throw new RefreshError(_('No source to use'),
                _('Turn on at least one source of pictures in the settings.'));
        }

        const hd = this._settings.get_string(this._network_monitor.get_network_metered()
            ? 'image-resolution-metered'
            : 'image-resolution') === 'hd';
        const context = {
            cancellable,
            hd,
            httpSession: this._httpSession,
            settings: this._settings,
            useThumbnail: this._settings.get_boolean('use-thumbnail'),
        };
        const order = Picker.sortSources(usable, this._settings.get_string('source-mode'), this.data['source']);
        Utils.ext_log(`Sources to try: ${order.join(', ')}`);

        const problems = [];
        let retryAfter;
        for (const id of order) {
            try {
                // One source at a time: the next one is needed only if this one fails
                // eslint-disable-next-line no-await-in-loop
                const pictures = (await Sources.SOURCES[id].list(context)).map(limit_picture).filter(Boolean);
                // eslint-disable-next-line no-await-in-loop
                if (await this._tryPictures(pictures, hd, cancellable))
                    return;
                problems.push([id, _('no new picture of the wanted size')]);
            } catch (e) {
                if (cancellable.is_cancelled())
                    throw e;
                problems.push([id, describe_error(e)]);
                retryAfter = Math.max(retryAfter ?? 0, e === 429 ? RETRY_RATE_LIMIT_SECONDS : RETRY_NETWORK_ERROR);
            }
            Utils.ext_log(`${id}: ${problems.at(-1)[1]}`);
        }

        const error = new RefreshError(_('No new picture found'),
            problems.map(([id, text]) => `${Sources.SOURCES[id].label(_)}: ${text}`).join('\n'));
        error.retryAfter = retryAfter;
        throw error;
    }

    /**
     * @param {object[]} pictures Pictures of a source
     * @param {boolean} hd Whether the biggest version is going to be downloaded
     * @param {Gio.Cancellable} cancellable Cancelled when the extension is disabled
     * @returns {Promise<boolean>} Whether the background was changed
     */
    async _tryPictures(pictures, hd, cancellable) {
        const landscapeOnly = this._settings.get_boolean('landscape-only');
        const minWidth = this._settings.get_int('min-width');
        const refused = this._settings.get_strv('refused-pictures');
        const seen = this._settings.get_strv('seen-pictures');

        let attempts = 0;
        let missing;
        for (const picture of Picker.sortPictures(pictures, seen, this.data['id'])) {
            const filter = {
                landscapeOnly,
                minWidth: picture.path || hd && !picture.anyWidth ? minWidth : 0,
            };
            // A picture refused now may be fine after changing the settings
            const refusedId = `${landscapeOnly ? 'landscape' : 'any'} ${filter.minWidth} ${picture.url}`;
            if (refused.includes(refusedId) || !Picker.isSuitable(picture.width, picture.height, filter))
                continue;

            let filename;
            try {
                // eslint-disable-next-line no-await-in-loop
                filename = await this._getFile(picture, hd, filter, cancellable);
            } catch (e) {
                // This picture is gone, but the others may be there
                if (!(e >= 400 && e < 500) || e === 429 || ++attempts >= MAX_REFUSED_DOWNLOADS)
                    throw e;
                Utils.ext_log(`${picture.source}, ${picture.title}: ${describe_error(e)}`);
                missing = e;
                continue;
            }
            if (cancellable.is_cancelled())
                return false;
            if (filename) {
                this.data = {...picture, filename};
                this._settings.set_string('last-json', JSON.stringify(this.data));
                this._settings.set_uint64('last-refresh', Date.now());
                this._settings.set_strv('seen-pictures',
                    [...seen.filter(id => id !== picture.id), picture.id].slice(-MAX_SEEN));
                if (!this._isPinned())
                    this._setBackground();
                Library.deleteOldImages(this._settings);
                return true;
            }

            if (!picture.path) {
                refused.push(refusedId);
                this._settings.set_strv('refused-pictures', refused.slice(-MAX_REFUSED));
                if (++attempts >= MAX_REFUSED_DOWNLOADS)
                    return false;
            }
        }
        if (missing)
            throw missing;
        return false;
    }

    /**
     * @param {object} picture Informations about the picture
     * @param {boolean} hd Whether this is the biggest version
     * @param {object} filter See Picker.isSuitable
     * @param {Gio.Cancellable} cancellable Cancelled when the extension is disabled
     * @returns {Promise<string|null>} Path of the picture, null if it isn't suitable
     */
    async _getFile(picture, hd, filter, cancellable) {
        const isSuitable = ([extension, width, height]) =>
            IMAGE_EXTENSIONS.includes(extension) && Picker.isSuitable(width, height, filter);

        if (picture.path)
            return isSuitable(await Utils.get_image_info(picture.path)) ? picture.path : null;

        const folder = Utils.getDownloadFolder(this._settings);
        const index = Library.loadIndex(folder);
        const downloaded = Object.keys(index).find(name => index[name].id === picture.id);
        if (downloaded && (index[downloaded].url === picture.url || index[downloaded].hd && !hd) &&
            GLib.file_test(folder + downloaded, GLib.FileTest.EXISTS)) {
            Utils.ext_log(`${downloaded} already downloaded`);
            return isSuitable(await Utils.get_image_info(folder + downloaded)) ? folder + downloaded : null;
        }

        GLib.mkdir_with_parents(folder, 0o755);
        const temporary = Gio.File.new_for_path(`${folder}.download.part`);
        try {
            await this._download(picture.url, temporary, cancellable);
            const info = await Utils.get_image_info(temporary.get_path());
            if (cancellable.is_cancelled() || !isSuitable(info))
                return null;

            // Never replace a file that wasn't downloaded for this same picture
            let name = make_file_name(picture, info[0]);
            for (let i = 2; GLib.file_test(folder + name, GLib.FileTest.EXISTS) && index[name]?.id !== picture.id; i++)
                name = make_file_name({...picture, title: `${i} ${picture.title}`}, info[0]);
            temporary.move(Gio.File.new_for_path(folder + name), Gio.FileCopyFlags.OVERWRITE, null, null);
            Library.addToIndex(folder, name, {...picture, hd});
            return folder + name;
        } finally {
            if (temporary.query_exists(null))
                temporary.delete(null);
        }
    }

    async _download(url, file, cancellable) {
        Utils.ext_log(`Downloading ${Utils.hide_secrets(url)} to ${file.get_path()}`);
        const message = Soup.Message.new('GET', url);
        if (!message)
            throw new Error('Invalid address');

        let bytes_so_far = 0;
        const gotBodyDataId = message.connect('got-body-data', (__, size) => {
            bytes_so_far += size;
            const total_size = message.get_response_headers().get_content_length();
            if (total_size && !cancellable.is_cancelled()) {
                const percent = Math.floor(bytes_so_far / total_size * 100);
                this.refreshStatusItem.label.set_text(_('Download {0} done').replace('{0}', `${percent}%`));
            }
        });

        try {
            await Utils.replace_contents(file, await Utils.download_bytes(this._httpSession, message, cancellable,
                MAX_PICTURE_BYTES));
        } finally {
            message.disconnect(gotBodyDataId);
        }
    }

    _refreshDone(seconds) {
        this._updatePending = false;
        this._restartTimeout(seconds);
        this._updateMenuItems();
        Utils.ext_log('Refresh done.');
    }

    stop() {
        this._cancellable.cancel();
        Timer.remove_all();
        if (this._refreshHoursChangedId) {
            this._settings?.disconnect(this._refreshHoursChangedId);
            this._refreshHoursChangedId = null;
        }
        if (this._hideChangedId) {
            this._settings?.disconnect(this._hideChangedId);
            this._hideChangedId = null;
        }
        if (this._pinnedBackgroundChangedId) {
            this._settings?.disconnect(this._pinnedBackgroundChangedId);
            this._pinnedBackgroundChangedId = null;
        }
        if (this._menuOpenStateChangedId) {
            this.menu?.disconnect(this._menuOpenStateChangedId);
            this._menuOpenStateChangedId = null;
        }
        this.menu.removeAll();
    }
});


export default class NasaApodMultiExtension extends Extension {
    enable() {
        // Wikimedia refuses the requests that don't say what program they come from
        this._httpSession = new Soup.Session({
            user_agent: `NasaApodMulti/${this.metadata['version-name']} (wallpaper extension for GNOME Shell) `,
        });
        this._indicator = new NasaApodMultiIndicator(this);
        this._settings = this.getSettings();

        let position = this._settings.get_int('indicator-position');
        Main.panel.addToStatusArea(this.uuid, this._indicator, position, 'right');

        this._indicatorPositionChangedId = this._settings.connect('changed::indicator-position', (s, key) => {
            if (this._indicator) {
                let new_position = s.get_int(key);
                this._indicator.stop();
                this._indicator.destroy();
                this._indicator = new NasaApodMultiIndicator(this);
                Main.panel.addToStatusArea(this.uuid, this._indicator, new_position, 'right');
            }
        });
    }

    disable() {
        if (this._indicatorPositionChangedId) {
            this._settings?.disconnect(this._indicatorPositionChangedId);
            this._indicatorPositionChangedId = null;
        }
        this._indicator?.stop();
        this._indicator?.destroy();
        this._httpSession?.abort();
        this._httpSession = null;
        this._indicator = null;
        this._settings = null;
    }
}

