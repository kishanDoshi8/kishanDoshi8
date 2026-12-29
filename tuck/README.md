# tuck.kishandoshi.me

The page for [tuck](https://github.com/kishanDoshi8/tuck), a hotkey vault for
developers on Windows. Plain HTML and CSS with no build step, served by nginx on
the same droplet as kishandoshi.me.

| Path | What |
| --- | --- |
| `index.html` | The page |
| `privacy.html` | Privacy policy, the same text as `PRIVACY.md` in the tuck repo. The Microsoft Store listing links here; change both together. |
| `styles.css` | The app's own palette and type |
| `img/` | Screenshots and the demo video, rendered from tuck's frontend with fake data by the scripts in [`tuck-video/`](../tuck-video/) |

The page loads nothing from other sites (no scripts, web fonts or trackers), the
same promise the app makes. The nginx config below enforces it with a
Content-Security-Policy, so adding a script or an outside URL later means
changing that header too.

To preview it, open `index.html` in a browser.

## Set it up (once)

### 1. DNS

In DigitalOcean, open Networking, Domains, `kishandoshi.me`, and add a record:

| Type | Hostname | Will direct to | TTL |
| --- | --- | --- | --- |
| A | `tuck` | the droplet that serves kishandoshi.me | 3600 |

If kishandoshi.me also has an AAAA record, add one for `tuck` too, pointing at
the same droplet.

Check that it resolves to the same address as the main site (it can take a few
minutes):

```bash
dig +short tuck.kishandoshi.me
```

```bash
dig +short kishandoshi.me
```

### 2. The folder on the droplet

```bash
sudo mkdir -p /var/www/tuck.kishandoshi.me
```

```bash
sudo chown "$USER": /var/www/tuck.kishandoshi.me
```

### 3. Upload the page

From this repository, on your computer:

```bash
rsync -avz --delete --exclude README.md tuck/ user@your-droplet:/var/www/tuck.kishandoshi.me/
```

### 4. nginx

Create `/etc/nginx/sites-available/tuck.kishandoshi.me`:

```nginx
# Pages, CSS and the privacy policy revalidate on every visit, so an update shows
# at once; images and the video are cached for a day. The files have no hashes
# in their names, so a longer cache would keep old versions around.
map $sent_http_content_type $tuck_cache {
    default      "no-cache";
    ~^image/     "public, max-age=86400";
    ~^video/     "public, max-age=86400";
}

server {
    server_name tuck.kishandoshi.me;
    root /var/www/tuck.kishandoshi.me;
    index index.html;

    # All headers live here: an add_header inside a location would drop these.
    add_header Cache-Control $tuck_cache always;
    # No scripts and nothing from other sites, as the page promises.
    add_header Content-Security-Policy "default-src 'none'; style-src 'self'; img-src 'self'; media-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    location / {
        # Real 404s: this is a plain site, not a single-page app.
        try_files $uri $uri/ =404;
    }

    gzip on;
    gzip_types text/css image/svg+xml;
}
```

Turn it on and reload:

```bash
sudo ln -s /etc/nginx/sites-available/tuck.kishandoshi.me /etc/nginx/sites-enabled/
```

```bash
sudo nginx -t
```

```bash
sudo systemctl reload nginx
```

### 5. HTTPS

Once the DNS record resolves, add a certificate. certbot edits the server block
above to listen on 443 and redirects HTTP to HTTPS:

```bash
sudo certbot --nginx -d tuck.kishandoshi.me
```

Renewal is already scheduled by the certbot install that serves kishandoshi.me;
check it covers the new certificate:

```bash
sudo certbot renew --dry-run
```

### 6. Check it

```bash
curl -sI https://tuck.kishandoshi.me/ | grep -iE "^HTTP|content-security|cache-control"
```

```bash
curl -sI https://tuck.kishandoshi.me/img/tuck.mp4 | grep -iE "^HTTP|accept-ranges|cache-control"
```

The first should show `200`, the CSP header and `no-cache`; the second `200`,
`Accept-Ranges: bytes` (needed for the video to seek) and `max-age=86400`. Then
open the page and its browser console: there should be no CSP errors. Paste
the address into a LinkedIn post draft to see the preview image (`img/og.jpg`).

## Update it

Change the files here, then run the `rsync` from step 3 again. Nothing else is
needed; pages and CSS are never served from cache without asking the server first.

## Afterwards

- In Partner Center, set the Store listing's privacy policy URL to
  `https://tuck.kishandoshi.me/privacy.html` and its website to
  `https://tuck.kishandoshi.me`.
- On GitHub, set the tuck repository's website (About, the gear icon) to
  `https://tuck.kishandoshi.me`.
