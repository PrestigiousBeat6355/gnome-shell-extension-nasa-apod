'use strict';

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup';

import * as Utils from '../utils/utils.js';


/** File extensions that GNOME can show as a background. */
export const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'gif'];

/**
 * A picture offered by a source. Every source converts its own answer to this
 * shape, so that the rest of the extension doesn't know where it comes from.
 *
 * @typedef {object} Picture
 * @property {string} source Id of the source (see sources/index.js)
 * @property {string} id Unique id, always "<source>:<something>"
 * @property {string} date YYYY-MM-DD
 * @property {string} title Title
 * @property {string} explanation Description, may be empty
 * @property {string} [credit] Author and licence, shown as it is
 * @property {string} [website] Page about the picture
 * @property {string} [url] Where to download the picture from
 * @property {string} [path] Set instead of url when the picture is already on disk
 * @property {boolean} [anyWidth] Accept it even if it is narrower than the minimum
 * @property {number} [width] Width of the original, when the source tells it
 * @property {number} [height] Height of the original, when the source tells it
 */

/**
 * @param {string} html HTML fragment
 * @returns {string} Plain text
 */
export function strip_html(html) {
    if (!html)
        return '';
    return String(html)
        .replace(/<(style|script)\b[\s\S]*?<\/\1\s*>/gi, '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]*>/g, '')
        .replace(/&#(x[0-9a-f]+|\d+);/gi, (match, code) => {
            const val = code.toLowerCase().startsWith('x') ? parseInt(code.slice(1), 16) : parseInt(code, 10);
            return val <= 0x10FFFF ? String.fromCodePoint(val) : match;
        })
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&nbsp;/g, ' ')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/[ \t]+/g, ' ')
        .trim();
}

/**
 * @param {*} text Anything
 * @returns {string|undefined} The text if it is an http(s) address
 */
export function http_url(text) {
    return typeof text === 'string' && /^https?:\/\/[^\s/]/i.test(text) ? text : undefined;
}

/**
 * @param {Date} [date] A date, today by default
 * @param {number} [daysAgo] Days to subtract
 * @returns {string} YYYY-MM-DD (UTC)
 */
export function iso_date(date = new Date(), daysAgo = 0) {
    return new Date(date.getTime() - daysAgo * 24 * 3600 * 1000).toISOString().slice(0, 10);
}

/**
 * @param {Array} array Any array
 * @param {Function} [random] Returns a number in [0, 1)
 * @returns {Array} A shuffled copy
 */
export function shuffle(array, random = Math.random) {
    const copy = [...array];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

/**
 * @param {object} context See sources/index.js
 * @param {string} url Address of a JSON document
 * @returns {Promise<*>} The parsed document
 */
export async function get_json(context, url) {
    Utils.ext_log(`GET ${url}`);
    const message = Soup.Message.new('GET', url);
    if (!message)
        throw new Error(`Invalid address: ${url}`);
    message.get_request_headers().append('Accept', 'application/json');
    return JSON.parse(await Utils.make_request(context.httpSession, message, context.cancellable));
}

/**
 * @param {object} file A Gio.File
 * @param {object} cancellable A Gio.Cancellable
 * @returns {Promise<string>} Contents of the file
 */
export function read_text_file(file, cancellable) {
    return new Promise((resolve, reject) => {
        file.load_contents_async(cancellable, (_file, result) => {
            try {
                const [, contents] = _file.load_contents_finish(result);
                resolve(new TextDecoder('utf-8').decode(contents));
            } catch (e) {
                reject(e);
            }
        });
    });
}

/**
 * @param {string} path Path of a folder
 * @param {object} cancellable A Gio.Cancellable
 * @returns {Promise<object[]>} Gio.FileInfo of every entry, hidden files excluded
 */
export async function list_folder(path, cancellable) {
    const PRIORITY = GLib.PRIORITY_DEFAULT_IDLE;
    const enumerator = await new Promise((resolve, reject) => {
        Gio.File.new_for_path(path).enumerate_children_async(
            'standard::name,standard::type,standard::is-hidden,time::modified',
            Gio.FileQueryInfoFlags.NONE, PRIORITY, cancellable,
            (file, result) => {
                try {
                    resolve(file.enumerate_children_finish(result));
                } catch (e) {
                    reject(e);
                }
            });
    });

    const next = () => new Promise((resolve, reject) => {
        enumerator.next_files_async(100, PRIORITY, cancellable, (_enumerator, result) => {
            try {
                resolve(_enumerator.next_files_finish(result));
            } catch (e) {
                reject(e);
            }
        });
    });

    const entries = [];
    let batch;
    // eslint-disable-next-line no-await-in-loop
    while ((batch = await next()).length > 0)
        entries.push(...batch.filter(info => !info.get_is_hidden()));
    enumerator.close_async(PRIORITY, null, null);
    return entries;
}
