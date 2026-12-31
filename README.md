# Today's Movement

One page. One workout. Open it and press play.

The page shows a single workout. There is no menu and no archive.

## Add tomorrow's workout

Open `workouts.json` and add one object to the `workouts` list. That is the daily update.

```json
{
  "date": "2027-01-08",
  "day_label": "Day 8 of the January Challenge",
  "youtube_id": "xxxxxxxxxxx",
  "moves": [
    { "name": "Move name", "sets_reps": "3x10" }
  ],
  "shield": "Movement",
  "closing_line": "A short line for the end of the workout."
}
```

`date` is the calendar day the workout belongs to, written as `YYYY-MM-DD`.

The clock is America/Denver. At 7:00 PM MT, the next day's workout becomes the one on the page. At 7:00 PM MT on December 31, the page shows January 1.

If a date has no entry, the page shows the most recent earlier entry.

Leave `youtube_id` as `TBD` until the video is ready. Until that day has a real video, the page keeps showing the last released day.

## Use your own video file

To play a self-hosted MP4 instead of YouTube, add these fields to that day's object:

```json
"mp4_url": "videos/day-8.mp4",
"poster_url": "videos/day-8.jpg"
```

If `mp4_url` is set, the page plays that file and does not load YouTube. `poster_url` is optional. If it is missing, the page uses `poster.jpg`.

## GitHub Pages

Put these files at the root of the repository. The site is static, so there is no build step. `CNAME` contains `todaysmovement.com`. In the repository settings, set GitHub Pages to deploy from the root of the main branch, then point the domain at GitHub Pages.

## Preview locally

From this folder:

```sh
python3 -m http.server 8000
```

Then open `http://127.0.0.1:8000`.
