#!/bin/sh
# Makes the welcome-screen video from the original Pexels clip (see app/media/README.md).
# Run from the repo root: sh tools/make-welcome-video.sh path/to/original-1080p.mp4
# A 4-11.5s (looking both ways) -> B 25.3-29.8s (turning), 1s dissolves, last second dissolves into the first
F="eq=saturation=0.5:contrast=1.08:brightness=-0.04,curves=r='0/0.03 0.5/0.47 1/0.95':g='0/0.06 0.5/0.47 1/0.88':b='0/0.12 0.5/0.49 1/0.76'"
ffmpeg -loglevel error -y -i "$1" -filter_complex "[0:v]fps=25,scale=1280:-2,split=3[a][b][c];
[a]trim=4:11.5,setpts=PTS-STARTPTS[A];[b]trim=25.3:29.8,setpts=PTS-STARTPTS[B];[c]trim=3:4,setpts=PTS-STARTPTS[C];
[A][B]xfade=duration=1:offset=6.5[AB];[AB][C]xfade=duration=1:offset=10,$F,format=yuv420p[v]" -map "[v]" -an -c:v libx264 -profile:v high -preset slow -crf 27 -movflags +faststart -map_metadata -1 app/media/welcome.mp4
ffmpeg -loglevel error -y -i app/media/welcome.mp4 -frames:v 1 -q:v 5 app/media/welcome.jpg
