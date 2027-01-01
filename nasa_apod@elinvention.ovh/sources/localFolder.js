'use strict';

import GLib from 'gi://GLib';

import {IMAGE_EXTENSIONS, iso_date, list_folder, shuffle} from './common.js';


/**
 * The pictures are used where they are: nothing is copied, changed or deleted.
 *
 * @param {object} context See sources/index.js
 * @returns {Promise<import('./common.js').Picture[]>} In random order
 */
export async function list(context) {
    const folder = context.settings.get_string('local-folder');
    const pictures = (await list_folder(folder, context.cancellable))
        .filter(info => IMAGE_EXTENSIONS.includes(info.get_name().split('.').pop().toLowerCase()))
        .map(info => {
            const name = info.get_name();
            const path = GLib.build_filenamev([folder, name]);
            return {
                source: 'local',
                id: `local:${path}`,
                date: iso_date(new Date(info.get_attribute_uint64('time::modified') * 1000)),
                title: name.replace(/\.\w+$/, ''),
                explanation: '',
                path,
            };
        });
    return shuffle(pictures);
}
