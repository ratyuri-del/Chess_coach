# Chess Coach

A personal chess coach for Android, built from your own Lichess games.

- Downloads your games from Lichess (with Lichess computer analysis when it exists).
- Checks the rest on the phone with Stockfish.
- Finds the mistakes you repeat and turns each into a lesson: the idea in plain words, your own examples replayed on a board with arrows, and Lichess puzzles on that theme, matched to your level.

## Getting the app on your phone
Every push to `main` builds the app on GitHub. Open the repository's **Releases** page on your phone, download `ChessCoach.apk` from the newest release and open it. Android asks once to allow installing from your browser. Newer builds install over the old one and keep your progress.

## Notes
- Puzzles: the Lichess puzzle database (CC0). The build picks well-rated puzzles for 9 themes across all rating levels.
- Engine: Stockfish 19 lite (GPLv3), piece set cburnett.
- `signing/debug.keystore` is a fixed debug key so updates install over each other. It is for personal use only, not for Play Store publishing.
