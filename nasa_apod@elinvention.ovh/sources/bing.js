'use strict';

import {get_json, http_url} from './common.js';

const BASE_URL = 'https://www.bing.com';
// 8 is the most that Bing gives
const API_URL = `${BASE_URL}/HPImageArchive.aspx?format=js&idx=0&n=8&mkt=en-IN`;


/**
 * @param {object} response Response of HPImageArchive.aspx
 * @param {object} options Options
 * @param {boolean} options.hd Whether to use the biggest version
 * @returns {import('./common.js').Picture[]} Newest first
 */
export function parse(response, {hd}) {
    return (response['images'] ?? [])
        .filter(image => image['urlbase'] && image['wp'] !== false)
        .map(image => {
            // "Lions resting in a tree, Tanzania (© Somebody/Getty Images)"
            const text = image['copyright'] ?? '';
            const split = text.match(/^(.*?)\s*\((©.*)\)\s*$/);
            return {
                source: 'bing',
                id: `bing:${image['urlbase'].replace(/^.*id=/, '')}`,
                date: (image['enddate'] ?? '').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3'),
                title: image['title'] || (split ? split[1] : text),
                explanation: split ? split[1] : text,
                credit: split ? split[2] : undefined,
                website: http_url(image['copyrightlink']) ?? BASE_URL,
                url: `${BASE_URL}${image['urlbase']}_${hd ? 'UHD' : '1920x1080'}.jpg`,
            };
        });
}

/**
 * @param {object} context See sources/index.js
 * @returns {Promise<import('./common.js').Picture[]>} Newest first
 */
export async function list(context) {
    return parse(await get_json(context, API_URL), context);
}
