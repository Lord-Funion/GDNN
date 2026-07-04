# GDNN

GDNN is a dependency-free Geometry Dash inspired AI trainer. It runs as a local Python web app, renders an endless side-scrolling obstacle course, trains randomly initialized neural-network agents with neuroevolution, logs training to JSONL, and includes a browser video converter for those logs.

## Run

Double-click `run.bat`, or run:

```powershell
python server.py
```

The app opens at `http://127.0.0.1:8765/` or the next available port. Enter a training duration in `0h 0m` format, start training, and logs will be written to `logs/`.

## Video Converter

Open the converter from the app toolbar, or go to `/converter`. Pick one of the JSONL logs from `logs/` or upload a log file. The converter records the replay canvas into a `.webm` video using your browser.

## Files

- `server.py`: local server and disk logger.
- `public/index.html`: trainer UI.
- `public/app.js`: game, neural network, AI training, and logger client.
- `public/converter.html`: log-to-video page.
- `public/converter.js`: replay parser and WebM recorder.
- `logs/`: generated training logs.
