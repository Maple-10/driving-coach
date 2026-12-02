# Testing Dryv on real drives

Every accuracy number so far comes from simulated drives. This is how to get real ones.

1. On the phone, open **Settings** and turn on **Tester mode**.
2. Do a normal drive (15 to 30 minutes, with turns, lane changes and stop signs). Ideally a passenger or supervising driver notes the times of anything Dryv should catch.
3. After the drive, open each moment with **Watch** and answer **Did Dryv get this right?**
4. On the drive summary, under **Tester mode**, add anything Dryv missed (time + what happened).
5. Tap **Download this drive's data**. The file holds the drive's numbers and your answers, never video or sound.
6. Put the files in one folder and run:

   ```
   node tools/real-drive-report.mjs folder-of-drives/
   ```

   It prints, per skill, how many of Dryv's "you missed it" calls were real (precision) and how many real mistakes Dryv caught (recall).

Aim before launch: 95%+ precision on every skill that costs points, from at least 10 drives. A wrong "you missed it" hurts trust more than a missed catch, so thresholds should be tuned for precision first (`app/lib/analysis.js`, `app/lib/capture/*.js`).
