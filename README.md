# Pluck

A guitar string is stiff, so its partials are not exact multiples of one frequency. The sound does not
repeat exactly, and a tuner that measures the period gets a pitch that is a little too high. This
tuner starts from the period, then measures up to 20 partials and fits the equation of a stiff string to
them. It runs in the browser with no library, no build step and no server code.

On synthetic strings the fit is more accurate than the period methods. On recorded notes of a nylon guitar it
is not: its median difference from the measured partial 1 is 2.5 cents, and more than 2 cents on 54 of 89
notes. Thus the page shows whole cents, and it says "In tune" at 5 cents or less.

<p align="center">
  <img src="docs/img/tuning.gif" width="400" alt="The pointer of the tuner moves from 40 cents flat to the centre while an E2 string is tuned up.">
</p>

*The page in headless Chrome, in real time. The input is a synthetic E2 string in a WAV file, plucked
four times and tuned up from −40 cents.*

## Try it

Node 22 or later is necessary only for the local server and the tests.

```sh
npm start        # then open http://localhost:8000
```

Use the microphone and play one string, or play the built-in synthetic test string. The page finds the string, and
the drawn strings or the keys 1 to 6 lock it. The line at the bottom opens the tuning, the frequency of A4 and
the theme. The audio goes to a Worker in the page and no further. After the page loads, it makes no network
request, and the end-to-end test checks this.

In automatic mode, a sound more than 300 cents from each string gets no string and no instruction. If the audio
stops for 0.5 s, for example for a phone call or a muted device, the page removes the last pitch.

<p align="center">
  <img src="docs/img/app-laptop.png" width="100%" alt="The page on a laptop: the note A2, 12 cents flat, and beside it the waveform, likeness curve, spectrum, stiffness fit, spectrum over time and decay of six partials.">
</p>

<p align="center">
  <img src="docs/img/app-phone.png" width="30%" alt="The tuner on a phone screen with the dark theme.">
</p>

*Headless Chrome with the built-in synthetic A2 string at −12 cents, after two plucks: a laptop screen of 1440 by
900 pixels and the first screen of a phone of 390 by 844. On the phone, the graphs follow below.*

## The graphs

The graphs show the intermediate results of the same functions that give the pitch: the input frame, the
likeness curve of MPM, the spectrum from the FFT of this repo, the fit of the stiff string, the spectrum over
time and the level of partials 1 to 6. The question mark of each graph explains it in one line.

Before you start, the graphs show an example. The page computes it from the synthetic string, asks for no
permission and plays no sound. After a stop, the graphs keep the last data. The synthetic string obeys the model
that the fit uses, so its stiffness graph is exact, and a real string is not. One draw of the six graphs took 1
to 3 ms on a Core Ultra 9 285H. I did not measure a phone.

## Why stiffness matters

The partials of a stiff string are at

$$f_h = h f_0 \sqrt{1 + B h^2},$$

where $h$ is the partial number and $B$ is the inharmonicity coefficient. The pitch in this repo is the
frequency of partial 1. The McLeod pitch method (MPM) finds one period that agrees best with all of the
partials, so the sharp high partials pull its result up.

<p align="center">
  <img src="docs/img/stiffness.gif" width="560" alt="As B increases, the measured partials move up along the fitted curve, and the result of MPM moves up with them.">
</p>

*Synthetic A2 string with a bright tone, one 85 ms window for each value of $B$, SNR 40 dB. $B$ goes from 0
to 5·10⁻⁴ and back. The vertical axis is $f_h / h$ in cents from partial 1. Nothing is exaggerated.*

The error of MPM depends on the tone. With $B$ = 10⁻⁴ and an SNR of 40 dB, it is 0.8 cents for a soft tone
and 8.8 cents for a bright one. A longer window does not remove it.

## Method

<p align="center">
  <img src="docs/img/signal-chain.svg" width="900" alt="Block diagram: microphone, AudioWorklet, high-pass filter, MPM, partial peaks, line fit, display.">
</p>

*The parts of the page. The grey area runs in a Worker, because one frame takes 2.2 ms (median, Node 26,
Core Ultra 9 285H) and an audio block at 48 kHz lasts 2.7 ms.*

1. A high-pass filter removes rumble below the lowest string.
2. MPM gives a first estimate from the autocorrelation of an 85 ms frame.
3. A Hann-windowed spectrum gives the frequency of each partial. Each new peak improves the prediction for
   the next one, so the search interval stays narrow.
4. The square of the string equation is a line, $(f_h/h)^2 = f_0^2 + f_0^2 B h^2$. A weighted fit gives $f_0$ and
   $B$. The weights come from the noise between the partials, and Huber weights limit the effect of a wrong
   peak.
5. If the fit is not plausible, the result is that of MPM.

`src/pitch/` also has complete YIN and the peak of the FFT as baselines. All of the code is in this repo,
which includes the FFT.

## Results on synthetic strings

The benchmark uses the six open strings with a random error of up to 50 cents, at 48 kHz, with white noise.
Each value pools 600 trials. A gross error is more than 50 cents or no result, and the RMS error covers the
other trials.

<p align="center">
  <img src="docs/img/accuracy.svg" width="780" alt="RMS error against SNR for windows of 43, 85 and 171 ms, for four methods and the Cramér-Rao bound.">
</p>

*Stiff string with a soft tone, $B$ = 10⁻⁴. Points with 5% or more gross errors are not shown: this removes YIN
at 0 and 5 dB. The Cramér–Rao bound is the smallest standard deviation of an unbiased estimate. Its unknowns are
$f_0$, $B$, and the amplitude and phase of each partial. The decay rates and the noise power are known. The fit
is not unbiased, because it has a prior on $B$ and the condition $B \geq 0$. Thus the bound is a reference here
and not a strict limit. An ideal string ($B$ = 0) is on the edge of that condition.*

At 85 ms, the fit stays below MPM and YIN at each SNR. It does not reach the bound: the ratio is 2.3 at 20 dB
and 6 at 40 dB, where the leakage between the partials is larger than the noise. At 43 ms the partials of the
low strings are too close, and the fit is not better than MPM at 20 dB.

RMS error in cents and gross error rate, 85 ms, 20 dB:

| Method | Ideal string | Stiff, soft tone | Stiff, bright tone | Stiff, small microphone |
|---|---|---|---|---|
| FFT peak | 0.29 (0%) | 0.29 (0%) | 0.35 (0%) | 0.21 (41.7%) |
| YIN | 1.87 (0%) | 2.17 (0%) | 9.00 (0%) | 2.05 (0%) |
| MPM | 1.28 (0%) | 1.56 (0%) | 8.86 (0%) | 1.98 (0%) |
| MPM + partial fit | 0.23 (0%) | 0.23 (0%) | 0.10 (0%) | 0.15 (0%) |
| Cramér–Rao bound | 0.10 | 0.10 | 0.06 | 0.06 |

The peak of the FFT is a good method while partial 1 is the strongest. A small microphone weakens the low
frequencies, and then the peak is partial 2 of the low strings.

<p align="center">
  <img src="docs/img/gross-errors.svg" width="780" alt="Gross error rate against SNR. The FFT peak has 42 percent with the small microphone, and YIN fails at 0 and 5 dB.">
</p>

*Stiff string, 85 ms, all six strings. The small microphone is a second-order high-pass filter at 250 Hz. For
E2 alone, the FFT peak then has 100% gross errors. The curves of MPM and the fit are together near 0. YIN fails
below 10 dB because the noise lifts its dip above the threshold of 0.1.*

### When the signal does not follow the model

The signals above obey the equation that the fit uses. These signals do not.

<p align="center">
  <img src="docs/img/mismatch.svg" width="780" alt="RMS error and gross error rate for nine signals, for four methods.">
</p>

*Stiff string with a soft tone, 85 ms, 30 dB, 600 trials for each row. The reference is partial 1. Large
points: MPM and the fit. Small points: YIN and the FFT peak.*

- **Partials with their own errors.** If each partial is off by 2 cents (standard deviation), the fit has an RMS
  error of 1.86 cents and MPM has 1.49. At 5 cents, the values are 4.62 and 3.26. The fit loses, because it
  finds partial 1 from the other partials.
- **Hum or a second string.** At 10 dB below the string, these cause gross errors in 31% to 41% of the MPM
  results. The fit starts from MPM, so it fails with it. Damp the other strings.
- **Ideal string, little noise.** There is no bias to correct. At 40 dB, MPM has 0.03 cents and the fit 0.06.

All three period methods also make an octave error if the odd partials hold less than 5% of the power.

## Results on recorded notes

I used the guitar notes of the [University of Iowa Musical Instrument
Samples](https://theremin.music.uiowa.edu/MIS.html): a classical guitar in an anechoic chamber, recorded with
separate microphones. The terms permit use in any project. The recordings are not in this repo.

A recorded string has no exact known pitch. The reference is partial 1 in the right microphone over 0.5 s,
measured without a string model. The methods get 85 ms from the left microphone at the centre of that window.
Of the 105 notes, 92 passed the pluck detector, and in 90 of them the two microphones agreed on partial 1 to 1
cent. Their RMS difference is 0.16 cents.

<p align="center">
  <img src="docs/img/recordings.svg" width="780" alt="Cumulative distributions for 90 recorded notes: difference from partial 1, and change when noise is added.">
</p>

*90 notes, 96 kHz. A curve that stops below 1 has gross errors or larger values. (a) Difference from the
reference. (b) Change of each result when white noise is added at 20 dB. This one needs no reference.*

**The fit is not closer to partial 1 on this guitar.** Its median difference is 2.5 cents, and that of MPM is 2.3
cents. The RMS values are 4.9 and 4.3 cents. The fit is less sensitive to noise: the added noise changes it by 0.45
cents RMS, and MPM by 0.96. The FFT peak has a gross error in 29 of the 90 notes, most of them on E2 and A2.

<p align="center">
  <img src="docs/img/stiffness.svg" width="780" alt="Sharpness of the partials: a synthetic string follows the curve, and partial 1 of a recorded string is 5 cents away from it.">
</p>

*(a) Synthetic A2, 85 ms, 40 dB. (b) A recorded B3, fitted over 0.5 s. This note has the median distance between the
partials and the fit, 1.25 cents RMS.*

The fit is thus not more accurate on this real guitar. In (b), the high partials follow the string equation, but partial 1 is 5 cents above it. One possible cause is the
body of the guitar, which moves with the string near its resonances and shifts single partials. Thus the fractions
of a cent above are a property of synthetic strings. On this guitar, the choice of what to call the pitch already
changes the result by 2 to 5 cents.

## Limits

- I have no result for steel strings or a magnetic pickup, where $B$ and the brightness differ from this nylon
  guitar.
- The tests use headless Chrome on Linux with WAV files. I did not test a real microphone, a phone or Safari.
  The page makes its audio context in the click and asks to keep the screen on, both for phones, and neither is
  tested on one.
- The limit of 5 cents is a choice. On the recorded notes, the result of the fit was within 5 cents of partial 1
  in 63 of 89 cases.
- The recordings showed that rumble below 20 Hz breaks MPM (14 of 90 notes), and I added the high-pass filter
  because of this. They are thus not an independent test of that filter.
- The page shows no pitch if the clarity of MPM is below 0.8. In white noise this is an SNR of 6 dB.

## Reproduce

```sh
npm test                 # unit tests, a few seconds
npm run test:e2e         # the page in headless Chrome or Chromium, 1 min
npm run bench:quick      # 10 trials for each string, 6 s, writes nothing
npm run bench            # the tables in bench/results, 5 min with four threads
npm run recordings:fetch -- <folder>    # 570 MB from the University of Iowa
npm run recordings:check -- <folder>    # the tables in recordings/results
npm run figures          # all images, needs Chrome and ffmpeg
```

Each random signal has a fixed seed. There are no packages to install. If the browser is not in `PATH`, set
`CHROME` to its location.

## References

- P. McLeod and G. Wyvill, "A smarter way to find pitch", Proc. International Computer Music Conference.
- A. de Cheveigné and H. Kawahara, "YIN, a fundamental frequency estimator for speech and music", J. Acoust. Soc.
  Am. 111(4).
- H. Fletcher, "Normal vibration frequencies of a stiff piano string", J. Acoust. Soc. Am. 36(1).
- S. Kay, *Fundamentals of Statistical Signal Processing: Estimation Theory*, for the Cramér–Rao bound.
- University of Iowa Electronic Music Studios, Musical Instrument Samples, directed by L. Fritts.
