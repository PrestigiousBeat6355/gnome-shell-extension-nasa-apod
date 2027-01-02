'use strict';

import {shuffle} from '../sources/common.js';

// GNOME keeps the whole wallpaper in memory, 4 bytes for each pixel
const MAX_PIXELS = 100 * 1000 * 1000;


/**
 * Which source to try first, and which ones to fall back to if it has nothing.
 *
 * @param {string[]} usable Ids of the usable sources, in the order chosen by the user
 * @param {string} mode "random" or "sequence"
 * @param {string} [last] Id of the source of the current picture
 * @param {Function} [random] Returns a number in [0, 1)
 * @returns {string[]} The same ids, in the order they have to be tried
 */
export function sortSources(usable, mode, last, random = Math.random) {
    if (mode === 'sequence') {
        const start = usable.indexOf(last) + 1;
        return [...usable.slice(start), ...usable.slice(0, start)];
    }
    const first = usable[Math.floor(random() * usable.length)];
    return [first, ...usable.filter(id => id !== first)].filter(id => id !== undefined);
}

/**
 * New pictures first, then the ones already seen in random order.
 *
 * @param {import('../sources/common.js').Picture[]} pictures Pictures of a source
 * @param {string[]} seen Ids of the pictures already shown
 * @param {string} [current] Id of the current picture, which is left out
 * @param {Function} [random] Returns a number in [0, 1)
 * @returns {import('../sources/common.js').Picture[]} Sorted pictures
 */
export function sortPictures(pictures, seen, current, random = Math.random) {
    const others = pictures.filter(picture => picture.id !== current);
    return [
        ...others.filter(picture => !seen.includes(picture.id)),
        ...shuffle(others.filter(picture => seen.includes(picture.id)), random),
    ];
}

/**
 * @param {number} [width] Width in pixels, if known
 * @param {number} [height] Height in pixels, if known
 * @param {object} filter What the user wants
 * @param {boolean} filter.landscapeOnly Refuse portrait and square pictures
 * @param {number} filter.minWidth Refuse narrower pictures, 0 to accept any
 * @returns {boolean} False if the picture has to be refused
 */
export function isSuitable(width, height, {landscapeOnly, minWidth}) {
    if (!width || !height)
        return true;
    if (width * height > MAX_PIXELS)
        return false;
    return !(landscapeOnly && width <= height) && width >= minWidth;
}
