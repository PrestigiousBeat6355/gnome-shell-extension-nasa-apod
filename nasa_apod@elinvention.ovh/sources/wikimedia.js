'use strict';

import {get_json, http_url, iso_date, strip_html} from './common.js';

const API_URL = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2';
const DAYS = 7;
// Wikimedia only serves a few widths, these are two of them
const HD_WIDTH = 3840;
const LOW_WIDTH = 1280;


/**
 * @param {object} response prop=images of the Template:Potd/YYYY-MM-DD pages
 * @returns {Map<string, string>} Date of every file
 */
export function parse_days(response) {
    const days = new Map();
    for (const page of response['query']?.['pages'] ?? []) {
        const date = page['title'].split('/').pop();
        for (const image of page['images'] ?? []) {
            if (!days.has(image['title']))
                days.set(image['title'], date);
        }
    }
    return days;
}

/**
 * @param {object} response prop=imageinfo of the files
 * @param {Map<string, string>} days Result of parse_days
 * @returns {import('./common.js').Picture[]} Newest first
 */
export function parse_files(response, days) {
    const pictures = [];
    for (const page of response['query']?.['pages'] ?? []) {
        const info = page['imageinfo']?.[0];
        if (!info || !days.has(page['title']) || !info['mime']?.startsWith('image/'))
            continue;

        // A thumbnail also turns TIFF and SVG into something GNOME can show
        const url = http_url(info['thumburl'] ?? info['url'])?.split('?')[0];
        if (!url)
            continue;

        const meta = name => strip_html(info['extmetadata']?.[name]?.['value']).replace(/\s*\n\s*/g, ' ');
        pictures.push({
            source: 'wikimedia',
            id: `wikimedia:${page['title']}`,
            date: days.get(page['title']),
            title: page['title'].replace(/^File:/, '').replace(/\.\w+$/, '').replace(/_/g, ' '),
            explanation: meta('ImageDescription'),
            credit: [meta('Artist'), meta('LicenseShortName')].filter(Boolean).join(', ') || undefined,
            website: http_url(info['descriptionurl']),
            url,
            width: info['width'],
            height: info['height'],
        });
    }
    return pictures.sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * @param {object} context See sources/index.js
 * @returns {Promise<import('./common.js').Picture[]>} Newest first
 */
export async function list(context) {
    const templates = [];
    for (let i = 0; i < DAYS; i++)
        templates.push(`Template:Potd/${iso_date(new Date(), i)}`);
    const days = parse_days(await get_json(context,
        `${API_URL}&prop=images&imlimit=50&titles=${encodeURIComponent(templates.join('|'))}`));
    if (days.size === 0)
        return [];

    const parameters = [
        'prop=imageinfo',
        `iiprop=${encodeURIComponent('url|size|mime|extmetadata')}`,
        `iiurlwidth=${context.hd ? HD_WIDTH : LOW_WIDTH}`,
        `iiextmetadatafilter=${encodeURIComponent('Artist|LicenseShortName|ImageDescription')}`,
        'iiextmetadatalanguage=en',
        `titles=${encodeURIComponent([...days.keys()].join('|'))}`,
    ];
    return parse_files(await get_json(context, `${API_URL}&${parameters.join('&')}`), days);
}
