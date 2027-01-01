# NASA APOD Multi

A modified version of [NASA APOD Wallpaper Changer](https://github.com/Elinvention/gnome-shell-extension-nasa-apod)
by Elia Argentieri. It changes the wallpaper with pictures from many sources:

- NASA astronomy picture of the day;
- Bing daily picture;
- Wikimedia Commons picture of the day;
- a folder with your own pictures;
- a JSON list of pictures (see below).

It has its own id (`nasa-apod-multi@prestigiousbeat6355.github.io`) and its own settings, so the updates of the
original extension on extensions.gnome.org never overwrite it.

## Install

Download the zip, or build it with `make build`, then:

```bash
gnome-extensions install --force nasa-apod-multi@prestigiousbeat6355.github.io.zip
```

Log out and log in again, then:

```bash
gnome-extensions disable nasa_apod@elinvention.ovh   # only if the original is installed
gnome-extensions enable nasa-apod-multi@prestigiousbeat6355.github.io
```

To go back to the original:

```bash
gnome-extensions uninstall nasa-apod-multi@prestigiousbeat6355.github.io
gnome-extensions enable nasa_apod@elinvention.ovh
```

## How a picture is chosen

Everything is in the *Sources* page of the settings.

1. Every *N* hours a source is chosen, at random or following the order of the list.
2. The newest picture of that source that wasn't shown yet is used. When all of them were shown, an older one
   from the last week is shown again.
3. Pictures that are not landscape, or too small, are skipped. The size of some of them is known only after
   the download: they are deleted and never downloaded again.
4. If a source has nothing suitable or can't be reached, the others are tried in the order of the list.

Your own folder is only read: nothing in it is changed or deleted. Subfolders are not searched. *Days to keep images*
only deletes the pictures that the extension downloaded.

## Custom JSON

The address can start with `https://`, `http://` or `file:///`. Only the address of each picture is required:

```json
{
  "images": [
    {
      "url": "https://example.com/rann.jpg",
      "title": "Rann of Kutch",
      "description": "White desert at sunset",
      "credit": "Photo by somebody, CC BY 4.0",
      "link": "https://example.com/about-rann",
      "date": "2027-01-01",
      "width": 3840,
      "height": 2160
    },
    { "url": "https://example.com/gir.jpg" }
  ]
}
```

A plain list (`[...]`) works too, also of addresses only: `["https://example.com/a.jpg", "https://example.com/b.jpg"]`.
JPEG, PNG, WebP and GIF pictures are supported.

## Merging the updates of the original

The code stays in the folder `nasa_apod@elinvention.ovh/`, like in the original, to make the merge easier:

```bash
git remote add upstream https://github.com/Elinvention/gnome-shell-extension-nasa-apod.git
git fetch upstream && git merge upstream/main
```

Most of the updates merge by themselves. `extension.js` is the file most likely to conflict, because choosing and
downloading pictures was rewritten. On GitHub, *Sync fork* is safe for the `main` branch; on `multi-source` never
press *Discard commits*, because it deletes these changes.

What follows is the README of the original extension.

---

# GNOME shell extension NASA APOD

Let this simple GNOME shell extension change your wallpaper every day to the
NASA's Astronomy Picture Of the Day. It will also show a notification
containing the title and the explanation of the image.

*Disclaimer*: this extension is unofficial and not affiliated with NASA in any way.
Also note that some images might be protected by copyright.

## Supported GNOME Versions

The extension is maintained across several active branches depending on your GNOME Shell version:

- **`main` branch**: Supports **GNOME 45 through 51+** (modern ES Modules, GTK4 & Libadwaita, Soup 3.0).
- **[`gnome-43-44`](https://github.com/Elinvention/gnome-shell-extension-nasa-apod/tree/gnome-43-44) branch**: Supports legacy **GNOME 43 and 44** (GJS legacy imports, GTK4, Soup 3.0).
- **[`gnome-40-42`](https://github.com/Elinvention/gnome-shell-extension-nasa-apod/tree/gnome-40-42) branch**: Supports legacy **GNOME 40, 41, and 42** (GJS legacy imports, GTK3, Soup 2.4).

When installing from [extensions.gnome.org], the website automatically selects the compatible package for your GNOME Shell version.

## Install

You can install the latest release from [extensions.gnome.org] or download it
from [Github releases][releases].

## Testing

You can help with development by contributing code, testing and reporting issues.

To proceed you need to install dependencies. The method to install them
depends on the distribution you are using. The dependencies are:

1. glib
2. intltool
3. npm

In case you are using *nix*, just run `nix-shell` to bring all required
dependencies in your environment.

The commands below download and install the current development version:

```bash
git clone https://github.com/Elinvention/gnome-shell-extension-nasa-apod.git
cd gnome-shell-extension-nasa-apod

# If on GNOME 43 or 44, switch to the matching branch:
# git checkout gnome-43-44
# If on GNOME 40–42, switch to the legacy branch:
# git checkout gnome-40-42

make enable
```

You can uninstall by running `make uninstall`.

### Testing with Distrobox

You can test the extension on different GNOME Shell versions without setting up full virtual machines by running a nested GNOME Shell instance inside a [Distrobox](https://distrobox.it) container.

1. **Create and enter a container** matching your target GNOME version (e.g. Fedora 34 for GNOME 40, Fedora 36 for GNOME 42, etc.):
   ```bash
   distrobox create -i registry.fedoraproject.org/fedora:34 -n gnome40-test
   distrobox enter gnome40-test
   ```

2. **Install dependencies and GNOME Shell** inside the container:
   ```bash
   sudo dnf install gnome-shell gnome-extensions-app make gettext intltool glib2-devel
   ```
   *(Note: if Mutter cannot find the system D-Bus socket, link it with: `sudo ln -sf /run/host/run/dbus/system_bus_socket /run/dbus/system_bus_socket`)*

3. **Install the extension** inside the container:
   ```bash
   cd gnome-shell-extension-nasa-apod
   # Switch branch if testing GNOME 43-44:
   # git checkout gnome-43-44
   # Switch branch if testing GNOME 40-42:
   # git checkout gnome-40-42
   make install
   ```

4. **Launch the nested GNOME Shell**:
   Start a clean D-Bus session and launch the nested shell in the background, then enable the extension:
   ```bash
   dbus-run-session bash
   gnome-shell --nested --wayland --no-x11 &
   gnome-extensions enable nasa_apod@elinvention.ovh
   ```
   * The `--no-x11` flag avoids Xwayland permission issues in rootless containers.
   * If running from NixOS or a system where host environment variables leak into the container, sanitize them before launching:
     ```bash
     env -u GIO_EXTRA_MODULES -u GI_TYPELIB_PATH -u GDK_PIXBUF_MODULE_FILE -u GTK_PATH -u NIX_GSETTINGS_OVERRIDES_DIR \
         XDG_DATA_DIRS=/usr/local/share:/usr/share XDG_CONFIG_DIRS=/etc/xdg \
         dbus-run-session bash
     ```

## Versioning

This project follows a GNOME-major SemVer scheme:

`v<GNOME_BASE>.<RELEASE>.<PATCH>`

- **`<GNOME_BASE>`**: The baseline GNOME version supported by the branch:
  - `45` on `main` for modern GNOME environments (GNOME 45+ with ESM).
  - `43` on `gnome-43-44` for legacy GNOME environments (GNOME 43–44 with Soup 3.0).
  - `40` on `gnome-40-42` for legacy GNOME environments (GNOME 40–42 with Soup 2.4).
- **`<RELEASE>`**: Minor/feature releases for that specific branch.
- **`<PATCH>`**: Bugfix and maintenance releases.

In `metadata.json`, the user-visible version is specified using `"version-name"` (e.g. `"45.1.0"`). The legacy integer `"version"` field is managed directly by [extensions.gnome.org] to prevent conflicting upload counters across branches.

Release tags use the format `v<GNOME_BASE>.<RELEASE>.<PATCH>` and include changelogs following [Keep a Changelog](https://keepachangelog.com/).

## Translations

You can contribute translations using a software like [Poedit].

1. Download the latest template file (.pot) from [releases].
2. Open the .pot file with Poedit.
2. Choose the language you want to translate to.
3. Translate each string.
4. Save the translation .po file in `nasa_apod@elinvention.ovh/locale/`.
5. You can either make a pull request or make an issue and attach the file or even
send it to me by email (see my profile).

## Screenshots

![NASA APOD extension][screenshot1]  
![Settings][screenshot2]  
![Settings About][screenshot3]  

[screenshot1]: https://github.com/Elinvention/gnome-shell-extension-nasa-apod/blob/main/screenshots/4.png
[screenshot2]: https://github.com/Elinvention/gnome-shell-extension-nasa-apod/blob/main/screenshots/5.png
[screenshot3]: https://github.com/Elinvention/gnome-shell-extension-nasa-apod/blob/main/screenshots/6.png
[extensions.gnome.org]: https://extensions.gnome.org/extension/1202/nasa-apod/
[Poedit]: https://poedit.net/
[releases]: https://github.com/Elinvention/gnome-shell-extension-nasa-apod/releases
