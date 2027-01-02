'use strict';

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Utils from './utils.js';

/*
 * List of the pictures downloaded by this extension, kept next to them.
 * It remembers title, credit and source of each one, and it is the only thing
 * that decides what can be deleted: files that are not in it belong to the user.
 */
const INDEX_NAME = '.wallpapers.json';


/**
 * @param {string} folder Download folder, with the final slash
 * @returns {object} Picture informations by file name
 */
export function loadIndex(folder) {
    try {
        const [, contents] = GLib.file_get_contents(folder + INDEX_NAME);
        const index = JSON.parse(new TextDecoder('utf-8').decode(contents));
        return Object.fromEntries(Object.entries(index).filter(([, picture]) => picture && typeof picture === 'object'));
    } catch {
        return {};
    }
}

/**
 * @param {string} folder Download folder, with the final slash
 * @param {object} index Picture informations by file name
 */
function saveIndex(folder, index) {
    GLib.file_set_contents(folder + INDEX_NAME, JSON.stringify(index, null, 1));
}

/**
 * @param {string} folder Download folder, with the final slash
 * @param {string} fileName Name of the downloaded file
 * @param {object} picture Picture informations
 */
export function addToIndex(folder, fileName, picture) {
    const index = loadIndex(folder);
    for (const name in index) {
        if (!GLib.file_test(folder + name, GLib.FileTest.EXISTS))
            delete index[name];
    }
    index[fileName] = {...picture, downloaded: Date.now()};
    saveIndex(folder, index);
}

/**
 * Deletes the pictures downloaded more than keep-days days ago.
 *
 * @param {object} settings Gio.Settings object
 */
export function deleteOldImages(settings) {
    const keepDays = settings.get_int('keep-days');
    if (keepDays <= 0)
        return;

    const folder = Utils.getDownloadFolder(settings);
    const index = loadIndex(folder);
    const oldest = Date.now() - keepDays * 24 * 3600 * 1000;
    const pinned = settings.get_string('pinned-background');
    const background = Utils.getCurrentBackgroundUri();
    let changed = false;

    for (const [name, picture] of Object.entries(index)) {
        const file = Gio.File.new_for_path(folder + name);
        // The index is a file that anybody can edit: never leave the folder
        if (name.includes('/') || !(picture?.downloaded < oldest) || name === pinned || file.get_uri() === background)
            continue;
        try {
            file.delete(null);
            Utils.ext_log(`Deleted old image: ${name}`);
        } catch (e) {
            if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND)) {
                Utils.ext_log(`Could not delete ${name}: ${e}`);
                continue;
            }
        }
        delete index[name];
        changed = true;
    }
    if (changed)
        saveIndex(folder, index);
}
