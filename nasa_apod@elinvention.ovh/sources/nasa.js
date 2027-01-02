'use strict';

import {get_json, http_url, strip_html} from './common.js';

const API_URL = 'https://science.nasa.gov/wp-json/wp/v2/apod-basic';
const DAYS = 7;


/**
 * @param {object} entry A video of the apod-basic endpoint
 * @param {boolean} hd Whether to return the biggest version
 * @returns {string|undefined} Address of a still image of the video
 */
function video_thumbnail(entry, hd) {
    const embed = `${entry['basic_html'] ?? ''} ${entry['url'] ?? ''}`
        .match(/youtube(?:-nocookie)?\.com\/embed\/([a-zA-Z0-9_-]+)/);
    if (embed)
        return `https://i.ytimg.com/vi/${embed[1]}/${hd ? 'maxresdefault' : 'hqdefault'}.jpg`;
    return undefined;
}

/**
 * @param {object|object[]} response Response of the apod-basic endpoint
 * @param {object} options Options
 * @param {boolean} options.hd Whether to use the biggest version
 * @param {boolean} options.useThumbnail Whether to use a still image for the videos
 * @returns {import('./common.js').Picture[]} Newest first
 */
export function parse(response, {hd, useThumbnail}) {
    const entries = Array.isArray(response) ? response : [response];
    return entries.map(entry => {
        const image = http_url(entry['hdurl'])?.split('?')[0].replace(/^http:/i, 'https:');
        let url;
        if (entry['media_type'] === 'image')
            url = image;
        else if (useThumbnail)
            url = video_thumbnail(entry, hd) ?? image;
        if (url && url === image && !hd)
            url = `${image}?w=960`;

        const copyright = strip_html(entry['copyright'] ?? entry['credit'] ?? '').replace(/\s+/g, ' ');
        return {
            source: 'nasa',
            id: `nasa:${entry['date']}`,
            date: entry['date'],
            title: strip_html(entry['title']),
            explanation: strip_html(entry['explanation']).replace(/^Explanation:\s*/, ''),
            credit: copyright ? `Copyright © ${copyright}` : undefined,
            website: http_url(entry['permalink']) ?? 'https://science.nasa.gov/apod/',
            url,
            // YouTube has nothing wider than 1280 pixels, and the user asked for these
            anyWidth: entry['media_type'] === 'video',
        };
    }).filter(picture => picture.url && picture.date);
}

/**
 * @param {object} context See sources/index.js
 * @returns {Promise<import('./common.js').Picture[]>} Newest first
 */
export async function list(context) {
    return parse(await get_json(context, `${API_URL}?per_page=${DAYS}`), context);
}
