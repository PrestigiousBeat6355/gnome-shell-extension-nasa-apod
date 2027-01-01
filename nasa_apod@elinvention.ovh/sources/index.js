'use strict';

import * as Nasa from './nasa.js';
import * as Bing from './bing.js';
import * as Wikimedia from './wikimedia.js';
import * as LocalFolder from './localFolder.js';
import * as CustomJson from './customJson.js';


/**
 * Every source has:
 * - label(_): its name, _ is gettext (the shell and the preferences import it
 *   from different places);
 * - setting: optional key that must not be empty for the source to work;
 * - needsNetwork(settings): whether it works offline;
 * - list(context): a promise of the pictures it offers, best first.
 *
 * context holds: settings, httpSession, cancellable, hd (use the biggest
 * version) and useThumbnail (use a still image in place of NASA's videos).
 *
 * To add a source write its module, add it here and to the default values of
 * the source-order and enabled-sources keys.
 */
export const SOURCES = {
    nasa: {
        label: _ => _('NASA picture of the day'),
        needsNetwork: () => true,
        list: Nasa.list,
    },
    bing: {
        label: _ => _('Bing daily picture'),
        needsNetwork: () => true,
        list: Bing.list,
    },
    wikimedia: {
        label: _ => _('Wikimedia Commons picture of the day'),
        needsNetwork: () => true,
        list: Wikimedia.list,
    },
    local: {
        label: _ => _('My folder'),
        setting: 'local-folder',
        needsNetwork: () => false,
        list: LocalFolder.list,
    },
    custom: {
        label: _ => _('Custom JSON'),
        setting: 'custom-json-url',
        needsNetwork: () => true,
        list: CustomJson.list,
    },
};

/**
 * @param {object} settings Gio.Settings object
 * @returns {string[]} Ids of all the sources, in the order chosen by the user
 */
export function getOrder(settings) {
    const order = settings.get_strv('source-order').filter((id, i, all) => id in SOURCES && all.indexOf(id) === i);
    // Sources added by a newer version go last
    return order.concat(Object.keys(SOURCES).filter(id => !order.includes(id)));
}

/**
 * @param {object} settings Gio.Settings object
 * @param {string} id Id of a source
 * @returns {boolean} False if the user still has to fill something in
 */
export function isConfigured(settings, id) {
    const key = SOURCES[id].setting;
    return !key || settings.get_string(key).trim() !== '';
}

/**
 * @param {object} settings Gio.Settings object
 * @returns {string[]} Ids of the sources that can be used, in the order chosen by the user
 */
export function getUsable(settings) {
    const enabled = settings.get_strv('enabled-sources');
    return getOrder(settings).filter(id => enabled.includes(id) && isConfigured(settings, id));
}
