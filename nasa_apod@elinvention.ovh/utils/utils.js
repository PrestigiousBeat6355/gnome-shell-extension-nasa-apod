'use strict';

import Gio from 'gi://Gio';
import GdkPixbuf from 'gi://GdkPixbuf';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup';


/**
 * @param {string} msg Message to log
 */
export function ext_log(msg) {
    console.log(`NASA APOD Multi extension: ${msg}`);
}

/**
 * @param {string} url Any address
 * @returns {string} The address without password and parameters, that may be private
 */
export function hide_secrets(url) {
    return String(url).replace(/^([a-z]+:\/\/)[^/?#]*@/i, '$1').replace(/[?#][\s\S]*$/, '?…').slice(0, 300);
}

/**
 * Stops a download that is bigger than expected.
 *
 * @param {Object} message Soup.message
 * @param {Object} [cancellable] Gio.Cancellable of the caller
 * @param {number} max_bytes Maximum size of the response
 * @returns {Object} limited: Gio.Cancellable to use for the request; finish: throws if it was too big
 */
function limit_size(message, cancellable, max_bytes) {
    const limited = new Gio.Cancellable();
    const cancelId = cancellable?.connect(() => limited.cancel());
    let bytes = 0, too_big = false;
    const dataId = message.connect('got-body-data', (_message, size) => {
        bytes += size;
        if (bytes > max_bytes && !too_big) {
            too_big = true;
            limited.cancel();
        }
    });
    return {
        limited,
        finish() {
            message.disconnect(dataId);
            if (cancelId)
                cancellable.disconnect(cancelId);
            if (too_big)
                throw new Error(`Bigger than ${formatSize(max_bytes)}`);
        },
    };
}

/**
 * @param {Object} object Object to dump in the log
 */
export function dump(object) {
    let output = '';
    for (let property in object)
        output += `${property}: ${object[property]};\n`;

    console.log(output);
}

/**
 * @param {Object} settings Gio.Settings object
 * @returns {string} Path to the download folder taken from settings
 */
export function getDownloadFolder(settings) {
    let folder = settings.get_string('download-folder');
    if (folder === '')
        folder = `${GLib.get_user_cache_dir()}/nasa-apod-multi/`;
    else if (!folder.endsWith('/'))
        folder += '/';
    return folder;
}

/**
 * @param {Object} settings Gio.Settings object
 * @param {string} [filename=null] Full path to the background (either uri or absolute path)
 */
export function setBackgroundBasedOnSettings(settings, filename = null) {
    let backgroundSettings = getBackgroundSettings();

    if ((typeof filename === 'string' || filename instanceof String) && !filename.startsWith('file://'))
        filename = Gio.File.new_for_path(filename).get_uri();

    if (settings.get_boolean('set-background')) {
        if (filename !== null) {
            // force gnome to reload the background
            backgroundSettings.reset('picture-uri');
            backgroundSettings.reset('picture-uri-dark');
            backgroundSettings.set_string('picture-uri', filename);
            backgroundSettings.set_string('picture-uri-dark', filename);
        }
        let option = settings.get_string('background-options');
        if (option !== 'default')
            backgroundSettings.set_string('picture-options', option);
    }

    Gio.Settings.sync();
    backgroundSettings.apply();
}

/**
 * @param {string} path The path to list
 */
export function list_files(path) {
    let dir = Gio.file_new_for_path(path);
    let files_iter = dir.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
    let file_names = [];
    let file;
    while ((file = files_iter.next_file(null)) !== null)
        file_names.push(file.get_name());

    file_names.sort();
    return file_names;
}

/**
 * @param {string} path The path to the directory
 * @returns {number} The total size of the directory in bytes
 */
export function getDirectorySize(path) {
    let dir = Gio.file_new_for_path(path);
    if (!dir.query_exists(null)) return 0;

    let files_iter = dir.enumerate_children('standard::size', Gio.FileQueryInfoFlags.NONE, null);
    let total_size = 0;
    let file;
    while ((file = files_iter.next_file(null)) !== null)
        total_size += file.get_size();

    return total_size;
}

/**
 * @param {number} bytes Number of bytes
 * @returns {string} Formatted string with units
 */
export function formatSize(bytes) {
    if (bytes === 0)
        return '0 B';
    const k = 1024;
    const sizes = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

/**
 * @param {string} path Path to an image created by this extension.
 * @returns {Object} Contains information parsed from the file name of the image.
 */
export function parse_path(path) {
    if (typeof path !== 'string')
        throw new TypeError('Expected a string path.');
    let info = {path};
    let splitSlash = path.split('/');
    info.filename = splitSlash.pop();
    info.directory = `${splitSlash.join('/')}/`;
    let splitDot = info.filename.split('.');
    info.extension = splitDot.pop();
    let splitDash = splitDot.join('.').split('-');
    info.date = splitDash.splice(0, 3).join('-');
    info.title = splitDash.join('-');
    return info;
}

/**
 * @param {string} uri Uri to an image created by this extension.
 * @returns {Object} Contains information parsed from the file name of the image.
 */
export function parse_uri(uri) {
    let splitSlash = uri.split('/');
    let schema = `${splitSlash.splice(0, 2).join('/')}/`;
    let info = parse_path(splitSlash.join('/'));
    info.schema = schema;
    return info;
}

/**
 * @returns {Object} gsettings singleton with schema 'org.gnome.desktop.background'
 */
export function getBackgroundSettings() {
    if (getBackgroundSettings._instance)
        return getBackgroundSettings._instance;
    getBackgroundSettings._instance = new Gio.Settings({schema: 'org.gnome.desktop.background'});
    return getBackgroundSettings._instance;
}

/**
 * Returns the current background URI.
 *
 * @returns {string} The path to the image used as the current background.
 */
export function getCurrentBackgroundUri() {
    return getBackgroundSettings().get_string('picture-uri');
}

/**
 * @param {Object} httpSession Soup.Session
 * @param {Object} message Soup.message
 * @param {Object} [cancellable] Gio.Cancellable
 * @param {number} [max_bytes] Maximum size of the response
 * @returns a Promise that resolves with the response body
 */
export function make_request(httpSession, message, cancellable = null, max_bytes = Infinity) {
    const {limited, finish} = limit_size(message, cancellable, max_bytes);
    return new Promise((resolve, reject) => {
        httpSession.send_and_read_async(message, GLib.PRIORITY_DEFAULT, limited, (session, result) => {
            try {
                finish();
                const bytes = session.send_and_read_finish(result);
                if (message.status_code === Soup.Status.OK) {
                    // Successful request
                    let limit = message.get_response_headers().get_one('X-RateLimit-Limit');
                    let remaining = message.get_response_headers().get_one('X-RateLimit-Remaining');
                    if (limit && remaining)
                        ext_log(`${remaining}/${limit} requests per hour remaining`);

                    let decoder = new TextDecoder('utf-8');
                    let response = decoder.decode(bytes.get_data());

                    resolve(response);
                } else {
                    reject(message.status_code);
                }
            } catch (error) {
                reject(error);
            }
        });
    });
}

/**
 * @param {Object} httpSession Soup.Session
 * @param {Object} message Soup.message
 * @param {Object} [cancellable] Gio.Cancellable
 * @param {number} [max_bytes] Maximum size of the response
 * @returns a Promise that resolves with the downloaded bytes
 */
export function download_bytes(httpSession, message, cancellable = null, max_bytes = Infinity) {
    const {limited, finish} = limit_size(message, cancellable, max_bytes);
    return new Promise((resolve, reject) => {
        httpSession.send_and_read_async(message, GLib.PRIORITY_DEFAULT, limited, (session, response_task) => {
            try {
                finish();
                if (message.status_code === Soup.Status.OK) {
                    const total_size = message.get_response_headers().get_content_length();
                    ext_log(`Download size: ${total_size}B`);

                    const input_bytes = session.send_and_read_finish(response_task);
                    ext_log(`Downloaded ${input_bytes.get_size()}B`);

                    resolve(input_bytes);
                } else {
                    reject(message.status_code);
                }
            } catch (error) {
                reject(error);
            }
        });
    });
}

/**
 * @param {Object} file a GFile
 * @param {Object} input_bytes GBytes to replace the file contents with
 * @returns a Promise that resolves with etag string
 */
export function replace_contents(file, input_bytes) {
    return new Promise((resolve, reject) => {
        file.replace_contents_async(
            input_bytes,
            null,
            false,
            Gio.FileCreateFlags.REPLACE_DESTINATION,
            null,
            (_file, task) => {
                try {
                    const [, etag] = _file.replace_contents_finish(task);
                    ext_log(`etag ${etag}`);
                    resolve(etag);
                } catch (e) {
                    reject(e);
                }
            }
        );
    });
}

/**
 * @param {string} path The path to the directory
 * @returns {number} The mean size of the files in the directory in bytes
 */
export function getMeanImageSize(path) {
    let dir;
    try {
        dir = Gio.file_new_for_path(path);
    } catch {
        return 0;
    }
    
    if (!dir.query_exists(null)) return 0;

    let files_iter = dir.enumerate_children('standard::size', Gio.FileQueryInfoFlags.NONE, null);
    let total_size = 0;
    let count = 0;
    let file;
    while ((file = files_iter.next_file(null)) !== null) {
        total_size += file.get_size();
        count++;
    }

    if (count === 0) return 0;
    return total_size / count;
}

/**
 * @param {string} path Path of a picture
 * @returns {Promise<Array>} Extension for this kind of file ('' if it is not a picture), width and height
 */
export function get_image_info(path) {
    return new Promise(resolve => {
        GdkPixbuf.Pixbuf.get_file_info_async(path, null, (_source, result) => {
            try {
                const [format, width, height] = GdkPixbuf.Pixbuf.get_file_info_finish(result);
                const extension = format?.get_extensions()[0] ?? '';
                resolve([extension === 'jpeg' ? 'jpg' : extension, width, height]);
            } catch (e) {
                ext_log(`Could not read the size of ${path}: ${e}`);
                resolve(['', 0, 0]);
            }
        });
    });
}
