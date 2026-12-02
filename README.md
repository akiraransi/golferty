# Golferty

A daily golf leaderboard guessing game. Inspired by Wordle. Guess the winner of a men's major and the honorary 5th major “The Players Championship” from its final leaderboard in 5 guesses.

**Play it here:** https://akiraransi.github.io/golferty/

## Features
- A daily puzzle, plus randomized practice plays 
- Name autocomplete and typo suggestions
- Stats and streaks saved in your browser
- Shareable results

## Clue order (On the guess number)
1. Start: year and winning score
2. Wrong guess 1: places 5–10
3. Wrong guess 2: tournament and course
4. Wrong guess 3: places 2–4
5. Wrong guess 4: winner's country and initials

## Files
- `index.html`: page layout
- `style.css`: scoreboard look
- `data.js`: tournaments and leaderboards
- `game.js`: daily puzzle, clues, guesses, saving, stats and sharing

## Run it locally
Download the files into one folder and open `index.html`. No install or build step.

## Adding a tournament
Copy one object in `TOURNAMENTS` in `data.js` and change the values.
- The winner must be the first row.
- `pos` is the place as a number (T3 → 3). Other rows with `pos` 4 or lower appear in the "places 2–4" clue.
- Use 3-letter country codes from `COUNTRY_NAMES`, adding new ones there.

## Known limitation
The daily order is a seeded shuffle of the whole list, so adding tournaments later on can change today's puzzle and past ones.

## Credits
Made by Akira Ransi. Designed by Akira Ransi. Had Claude(AI) extract all the leaderboard data from Wikipedia, The Open, The Masters, and The Players into data.js. 
