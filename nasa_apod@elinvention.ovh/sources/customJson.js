'use strict';

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {get_json, http_url, iso_date, read_text_file, shuffle, strip_html} from './common.js';


/**
 * @param {object} entry A picture of the JSON document
 * @param {string[]} names Accepted names of the field, best first
 * @returns {*} The first one that holds something
 */
function field(entry, names) {
    for (const name of names) {
        if (entry[name] !== undefined && entry[name] !== null && entry[name] !== '')
            return entry[name];
    }
    return undefined;
}

/**
 * Only the address of the picture is required. See "Custom JSON" in README.md.
 *
 * @param {object|Array} response The JSON document
 * @param {object} options Options
 * @param {string} options.base Address of the document, to resolve relative addresses
 * @returns {import('./common.js').Picture[]} Same order as the document
 */
export function parse(response, {base}) {
    let entries = response;
    if (!Array.isArray(entries))
        entries = ['images', 'pictures', 'photos', 'data'].map(key => response?.[key]).find(Array.isArray) ?? [response];

    const pictures = [];
    for (let entry of entries) {
        if (typeof entry === 'string')
            entry = {url: entry};
        if (!entry || typeof entry !== 'object')
            continue;

        let url = field(entry, ['hdurl', 'image', 'url']);
        if (typeof url !== 'string')
            continue;
        try {
            url = http_url(GLib.Uri.resolve_relative(base, url, GLib.UriFlags.PARSE_RELAXED | GLib.UriFlags.ENCODED));
        } catch {
            url = undefined;
        }
        if (!url)
            continue;

        const date = String(field(entry, ['date']) ?? '');
        pictures.push({
            source: 'custom',
            id: `custom:${field(entry, ['id']) ?? url}`,
            date: /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 10) : iso_date(),
            title: strip_html(field(entry, ['title', 'name'])) ||
                GLib.uri_unescape_string(url.split(/[?#]/)[0].split('/').pop().replace(/\.\w+$/, ''), null) || 'Picture',
            explanation: strip_html(field(entry, ['description', 'explanation'])),
            credit: strip_html(field(entry, ['credit', 'copyright', 'author'])) || undefined,
            website: http_url(field(entry, ['website', 'link'])),
            url,
            width: Number(entry['width']) || undefined,
            height: Number(entry['height']) || undefined,
        });
    }
    return pictures;
}

/**
 * @param {object} context See sources/index.js
 * @returns {Promise<import('./common.js').Picture[]>} In random order
 */
export async function list(context) {
    const address = context.settings.get_string('custom-json-url').trim();
    const response = address.startsWith('file://')
        ? JSON.parse(await read_text_file(Gio.File.new_for_uri(address), context.cancellable))
        : await get_json(context, address);
    return shuffle(parse(response, {base: address}));
}
