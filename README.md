# GPS Camera by RAMALOYA

A camera app that stamps each photo with a map, address, coordinates, altitude, date and time. No ads and no sign-up.

## Android: download

Scan this with your phone's camera:

<img src="docs/download-qr.png" width="240" alt="QR code that downloads the GPS Camera app">

Or open this link on your phone: **[Download GPS-Camera-RAMALOYA.apk](https://github.com/Lohithl27/gps-camera-ramaloya/releases/latest/download/GPS-Camera-RAMALOYA.apk)**

### Install

1. Open the downloaded file.
2. If your phone asks, allow your browser to **install unknown apps**.
3. Tap **Install**, then open **GPS Camera**.
4. Allow the camera and your **precise** location.

Needs Android 8 or newer. Tested so far on one phone with Android 16.

## iPhone: use the website

1. Open **[gps-map-camera-taupe.vercel.app](https://gps-map-camera-taupe.vercel.app)** in Safari.
2. Tap Share, then **Add to Home Screen**, and open it from there.
3. Allow the camera and your **precise** location.
4. After taking a photo, tap **Save**, then **Save Image**.

## Your own watermark and Google map

The first time you open the app, type the watermark you want on your photos, or leave it empty for none. You can also paste your own Google Maps key, and the map on your photos then comes from Google. Without a key, the app uses a free map. Change both later in Settings.

To get a key, open [console.cloud.google.com](https://console.cloud.google.com), create a project with a billing account, turn on **Maps Static API**, then create an API key limited to that API. Accounts billed in India get [70,000 free map pictures a month](https://developers.google.com/maps/billing-and-pricing/pricing-india). Google charges for use above its free limit, so set a daily limit in the console. Never share your key.

## The app

| Camera | Saved photo | Settings |
|---|---|---|
| <img src="docs/images/app-camera.jpg" width="240" alt="Camera screen with the stamp, focus ring and brightness slider"> | <img src="docs/images/app-photo.jpg" width="240" alt="Saved photo with a Share button"> | <img src="docs/images/app-settings.jpg" width="240" alt="Settings for map style, altitude, units and a note"> |

## Sample photos

Satellite map:

<img src="docs/images/sample-portrait.jpg" width="360" alt="Upright sample with a satellite map stamp">

Street map, with a note:

<img src="docs/images/sample-landscape.jpg" width="560" alt="Sideways sample with a street map stamp and a note">

These pictures use a drawn scene and Mysore Palace as the example location.

## What it does

- Stamps the satellite or street map, address with PIN code, latitude, longitude, altitude, date and time
- Shows on the map which way the camera was facing
- Tap to focus, brightness slider, flash and front camera
- Optional note on each photo, such as a site name
- Small see-through watermark with your own text
- Google map with your own key, or a free map without one
- Saves to the gallery in the "GPS Camera" folder, with the location stored in the photo file

## Privacy

Photos stay on your phone unless you share them. To fill in the stamp, the app sends your coordinates to the phone's address service (Google on most phones), and to Esri, OpenStreetMap or, with your own key, Google for the map picture. Your watermark and key are saved only on your phone. It uses Open-Meteo for ground height and OpenStreetMap for the address only when the phone has no answer, or when you choose ground height in Settings.

Each saved photo shows and contains its exact location. Think about that before posting one publicly.

## Project files

| Folder | Contents |
|---|---|
| `app/` | The camera screen and stamp. This is also the complete website, hosted on Vercel. |
| `android/` | The Android app that wraps `app/`, and its build script |
| `docs/` | The QR code and the pictures on this page |

### Build the APK

Needs macOS or Linux, Java 17, and Android SDK `platforms;android-35` and `build-tools;35.0.0`.

```bash
./android/build.sh
```

The first build creates a signing key in `android/signing/`. Keep that folder private and backed up. An APK signed with a different key cannot update an app that is already installed.

## Credits

Maps: © OpenStreetMap contributors; Esri, Maxar, Earthstar Geographics. Ground height: Open-Meteo.
