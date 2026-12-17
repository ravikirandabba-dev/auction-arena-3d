# Custom Auction Audio Assets

This folder supports optional locally licensed broadcast audio overrides.

## SOLD Celebration Music Sting
By default, **AUCTION ARENA 3D** plays an original synthesized 4-second sports broadcast percussion + brass fanfare + stadium applause sting whenever a player is **SOLD**.

To supply your own authorized audio track (for example, an officially licensed stadium horn or celebration theme, 3–5 seconds long):
1. Copy your audio file into this folder as one of:
   - `celebration.mp3`
   - `celebration.wav`
   - `celebration.ogg`
2. Update `manifest.json`:
   ```json
   {
     "version": 1,
     "tracks": {
       "celebrationSting": {
         "enabled": true,
         "path": "/assets/audio/celebration.mp3"
       }
     }
   }
   ```
3. Reload the client. Never commit or distribute copyrighted third-party IPL broadcast music without explicit authorization.
