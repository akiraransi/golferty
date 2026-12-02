// game.js: game logic for Golferty
// reads TOURNAMENTS and COUNTRY_NAMES from data.js


// settings

// How many guesses the player gets
const MAX_GUESSES = 5;

// Puzzle #1 is this date (months count from 0, so 10 = November)
const LAUNCH_DATE = new Date(2026, 10, 16);

// Name of the save slot in the browser's localStorage
const STORAGE_KEY = "majorMystery.v1";

// Fixed number that decides the shuffled order of tournaments
const SHUFFLE_SEED = 20261116;

// What each wrong guess unlocks, in order (shown under the board)
const CLUE_DESCRIPTIONS = [
  "places 5–10",               // after 1 wrong guess
  "the tournament and course", // after 2 wrong guesses
  "places 2–4",                // after 3 wrong guesses
  "the winner's country and initials", // after 4 wrong guesses
];

// Milliseconds in one day
const MS_PER_DAY = 24 * 60 * 60 * 1000;


// small helpers

// Turns -11 into "-11", 3 into "+3", and 0 into "E"
function formatToPar(scoreToPar) {
  if (scoreToPar === 0) return "E";                 // even par
  if (scoreToPar > 0) return "+" + scoreToPar;      // over par
  return "−" + Math.abs(scoreToPar);                // under par (real minus sign)
}

// Picks the red or dark color class for a score
function scoreColorClass(scoreToPar) {
  return scoreToPar < 0 ? "score-under" : "score-over";
}

// Makes names easy to compare: "Ludvig Åberg" -> "ludvig aberg"
function normalizeName(rawName) {
  return rawName
    .normalize("NFD")                   // split letters from accents (Å -> A + ˚)
    .replace(/[̀-ͯ]/g, "")    // remove the accent marks
    .toLowerCase()                      // ignore capitals
    .replace(/[^a-z\s]/g, "")           // drop dots, dashes, etc.
    .replace(/\s+/g, " ")               // squash repeated spaces
    .trim();                            // remove spaces at the ends
}

// "Scottie Scheffler" -> "S. S."
function getInitials(fullName) {
  return fullName
    .split(" ")                                   // split into words
    .filter((word) => word.length > 0)            // ignore empty pieces
    .filter((word) => !/^(I|II|III|IV|Jr\.?)$/.test(word)) // skip "III", "Jr."
    .map((word) => word[0].toUpperCase() + ".")   // first letter + dot
    .join(" ");
}

// Creates an HTML element with an optional class and text in one line
function makeElement(tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text; // textContent is safe from HTML injection
  return element;
}

// Shows a small message at the top of the screen for a moment
function showToast(message) {
  const toastElement = document.getElementById("toast");
  toastElement.textContent = message;
  toastElement.hidden = false;
  clearTimeout(showToast.timerId);                             // restart the timer if one is running
  showToast.timerId = setTimeout(() => (toastElement.hidden = true), 2000);
}


// picking today's puzzle

// Number of days since launch (launch day = 0)
function getDayNumber(date = new Date()) {
  const startOfThatDay = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  // Math.round handles the 23- or 25-hour days when clocks change
  return Math.round((startOfThatDay - LAUNCH_DATE) / MS_PER_DAY);
}

// A random number generator that gives the SAME numbers every time for the same seed
// (called "mulberry32"). Everyone in the world gets the same puzzle order.
function createSeededRandom(seed) {
  let state = seed;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296; // number from 0 up to 1
  };
}

// Shuffles the list of tournament positions [0, 1, 2, ...] in a repeatable way
// (Fisher–Yates shuffle). Without this, puzzles would go in data.js order.
function buildPuzzleOrder(tournamentCount) {
  const order = Array.from({ length: tournamentCount }, (_, index) => index);
  const nextRandom = createSeededRandom(SHUFFLE_SEED);
  for (let lastIndex = order.length - 1; lastIndex > 0; lastIndex--) {
    const swapIndex = Math.floor(nextRandom() * (lastIndex + 1));
    [order[lastIndex], order[swapIndex]] = [order[swapIndex], order[lastIndex]];
  }
  return order;
}

const PUZZLE_ORDER = buildPuzzleOrder(TOURNAMENTS.length);

// Returns the tournament for a given day number
function getTournamentForDay(dayNumber) {
  // % wraps around so the game loops once every tournament has been used
  const positionInOrder = ((dayNumber % PUZZLE_ORDER.length) + PUZZLE_ORDER.length) % PUZZLE_ORDER.length;
  return TOURNAMENTS[PUZZLE_ORDER[positionInOrder]];
}


// saving and loading

// Default save data for a brand-new player
function createEmptySave() {
  return {
    dailyResults: {},          // { "0": { guesses: [...], status: "won" }, ... }
    stats: {
      played: 0,
      wins: 0,
      currentStreak: 0,
      maxStreak: 0,
      lastWinDay: null,        // day number of the most recent win
      distribution: [0, 0, 0, 0, 0], // wins in 1, 2, 3, 4, 5 guesses
    },
  };
}

// Reads the save from localStorage (try/catch because storage can be blocked)
function loadSave() {
  try {
    const savedText = localStorage.getItem(STORAGE_KEY);
    return savedText ? JSON.parse(savedText) : createEmptySave();
  } catch (error) {
    return createEmptySave(); // private mode or blocked storage: start fresh
  }
}

// Writes the save back to localStorage
function writeSave() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saveData));
  } catch (error) {
    // Storage is blocked; the game still works, it just won't remember
  }
}

let saveData = loadSave();


// game state

// Everything about the round being played right now
let currentGame = null;

// Sets up a round. isPractice = true means it won't touch stats.
function startGame(tournament, isPractice, dayNumber) {
  const savedResult = isPractice ? null : saveData.dailyResults[dayNumber];
  currentGame = {
    tournament: tournament,
    isPractice: isPractice,
    dayNumber: dayNumber,
    guesses: savedResult ? savedResult.guesses : [],    // resume today's guesses if any
    status: savedResult ? savedResult.status : "playing", // "playing", "won", or "lost"
  };
  hideDidYouMean();
  renderEverything();
}

// The winner is always the first row of the leaderboard
function getWinner() {
  return currentGame.tournament.leaderboard[0];
}

// How many guesses were wrong (this is what unlocks clues)
function countWrongGuesses() {
  const winnerName = normalizeName(getWinner().player);
  return currentGame.guesses.filter((guess) => normalizeName(guess) !== winnerName).length;
}

// Decides what's visible right now based on wrong guesses
function getVisibility() {
  const wrongGuessCount = countWrongGuesses();
  const isFinished = currentGame.status !== "playing";
  return {
    showLowerPlaces: isFinished || wrongGuessCount >= 1, // places 5–10
    showEvent: isFinished || wrongGuessCount >= 2,       // tournament + course
    showContenders: isFinished || wrongGuessCount >= 3,  // places 2–4
    showWinnerHint: isFinished || wrongGuessCount >= 4,  // country + initials
    showWinner: isFinished,                              // full winner name
  };
}


// player list for autocomplete

// Every unique player name in the data, sorted A–Z.
// The winner is always in this list, so it never gives the answer away by itself.
const LEADERBOARD_NAMES = TOURNAMENTS.flatMap((tournament) => tournament.leaderboard.map((row) => row.player));
const ALL_PLAYER_NAMES = Array.from(
  new Set([...LEADERBOARD_NAMES, ...EXTRA_PLAYER_NAMES])  // Set removes duplicates
).sort((nameA, nameB) => nameA.localeCompare(nameB));

// Finds names that match what the player typed (start of first OR last name)
function findMatchingNames(typedText) {
  const searchText = normalizeName(typedText);
  if (searchText.length < 2) return [];                    // wait for 2 letters
  return ALL_PLAYER_NAMES.filter((playerName) => {
    const cleanName = normalizeName(playerName);
    const words = cleanName.split(" ");
    return cleanName.startsWith(searchText) || words.some((word) => word.startsWith(searchText));
  }).slice(0, 8);                                          // show at most 8
}

// Returns the official spelling if the typed text exactly matches a known player
function findExactPlayer(typedText) {
  const searchText = normalizeName(typedText);
  return ALL_PLAYER_NAMES.find((playerName) => normalizeName(playerName) === searchText) || null;
}


// spelling help

// Levenshtein distance: the fewest single-letter edits (add, remove, or swap
// a letter) to turn one word into another. "shefler" -> "scheffler" = 2
function countEditsBetween(wordA, wordB) {
  // previousRow[j] = edits to turn the first i-1 letters of A into the first j letters of B
  let previousRow = Array.from({ length: wordB.length + 1 }, (_, index) => index);
  for (let i = 1; i <= wordA.length; i++) {
    const currentRow = [i];                                    // turning i letters into "" = i deletes
    for (let j = 1; j <= wordB.length; j++) {
      const lettersMatch = wordA[i - 1] === wordB[j - 1];
      currentRow[j] = Math.min(
        previousRow[j] + 1,                                    // delete a letter
        currentRow[j - 1] + 1,                                 // add a letter
        previousRow[j - 1] + (lettersMatch ? 0 : 1)            // keep or swap a letter
      );
    }
    previousRow = currentRow;
  }
  return previousRow[wordB.length];
}

// How different two strings are, from 0 (identical) to 1 (nothing alike)
function differenceScore(wordA, wordB) {
  const longestLength = Math.max(wordA.length, wordB.length, 1);
  return countEditsBetween(wordA, wordB) / longestLength;
}

// Highest difference that still counts as "probably a typo" (about 1 wrong letter in 3)
const TYPO_THRESHOLD = 0.34;

// Finds up to 3 known players the typed text probably meant.
// "tigr woods" -> Tiger Woods, "scheffler" -> Scottie Scheffler, "johnson" -> both Johnsons
function findLikelyPlayers(typedText) {
  const searchText = normalizeName(typedText);
  const typedOneWord = !searchText.includes(" ");

  const scoredPlayers = ALL_PLAYER_NAMES.map((playerName) => {
    const cleanName = normalizeName(playerName);
    let bestScore = differenceScore(searchText, cleanName);    // compare full names
    if (typedOneWord) {
      // One word typed: also compare it to each part of the name (first or last)
      cleanName.split(" ").forEach((namePart) => {
        bestScore = Math.min(bestScore, differenceScore(searchText, namePart));
      });
    }
    return { playerName: playerName, score: bestScore };
  });

  return scoredPlayers
    .filter((scored) => scored.score <= TYPO_THRESHOLD)       // close enough to be a typo
    .sort((first, second) => first.score - second.score)      // closest first
    .slice(0, 3)
    .map((scored) => scored.playerName);
}

// "tiger WOODS" -> "Tiger Woods" (for names we don't recognize)
function toTitleCase(rawText) {
  return rawText
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}


// handling a guess

// Step 1: figure out who the player meant
function submitGuess(typedText) {
  if (currentGame.status !== "playing") return;          // game already over
  hideDidYouMean();

  if (normalizeName(typedText).length < 3) {
    showToast("Type a player's name");
    return;
  }

  // Exact match (ignoring capitals and accents): guess right away
  const exactPlayer = findExactPlayer(typedText);
  if (exactPlayer) {
    commitGuess(exactPlayer);
    return;
  }

  // Close to someone we know: ask first
  const likelyPlayers = findLikelyPlayers(typedText);
  if (likelyPlayers.length > 0) {
    showDidYouMean(likelyPlayers, typedText);
    return;
  }

  // Nobody close: count it exactly as typed
  commitGuess(toTitleCase(typedText));
}

// Shows "Did you mean ___?" with a button per likely player
function showDidYouMean(likelyPlayers, typedText) {
  const panel = document.getElementById("did-you-mean");
  const buttonRow = document.getElementById("did-you-mean-buttons");
  buttonRow.innerHTML = "";

  likelyPlayers.forEach((playerName) => {
    const yesButton = makeElement("button", "primary-button", playerName);
    yesButton.addEventListener("click", () => commitGuess(playerName));
    buttonRow.appendChild(yesButton);
  });

  // Escape hatch: use the name exactly as typed
  const typedAsName = toTitleCase(typedText);
  const keepButton = makeElement("button", "secondary-button", "No, guess “" + typedAsName + "”");
  keepButton.addEventListener("click", () => commitGuess(typedAsName));
  buttonRow.appendChild(keepButton);

  panel.hidden = false;
}

function hideDidYouMean() {
  document.getElementById("did-you-mean").hidden = true;
}

// Step 2: actually use up a guess with this name
function commitGuess(playerName) {
  hideDidYouMean();

  // Don't let the same name be guessed twice
  const alreadyGuessed = currentGame.guesses.some(
    (guess) => normalizeName(guess) === normalizeName(playerName)
  );
  if (alreadyGuessed) {
    showToast("You already guessed " + playerName);
    return;
  }

  currentGame.guesses.push(playerName);

  // Check for a win, then for running out of guesses
  const isCorrect = normalizeName(playerName) === normalizeName(getWinner().player);
  if (isCorrect) {
    currentGame.status = "won";
  } else if (currentGame.guesses.length >= MAX_GUESSES) {
    currentGame.status = "lost";
  }

  // Only the daily puzzle is saved and counted in stats
  if (!currentGame.isPractice) {
    saveData.dailyResults[currentGame.dayNumber] = {
      guesses: currentGame.guesses,
      status: currentGame.status,
    };
    if (currentGame.status !== "playing") updateStats();
    writeSave();
  }

  clearGuessInput();
  renderEverything();

  // A wrong guess (game still going) briefly highlights the new clue
  if (!isCorrect && currentGame.status === "playing") flashNewClue();

  // Pop up the answer card a moment after the game ends
  if (currentGame.status !== "playing") {
    setTimeout(showRevealCard, 400);
  }
}

// Updates win/loss numbers when a daily game finishes
function updateStats() {
  const stats = saveData.stats;
  stats.played += 1;

  if (currentGame.status === "won") {
    stats.wins += 1;
    stats.distribution[currentGame.guesses.length - 1] += 1; // e.g. won in 3 -> slot 2
    // Streak continues only if yesterday was also a win
    const wonYesterday = stats.lastWinDay === currentGame.dayNumber - 1;
    stats.currentStreak = wonYesterday ? stats.currentStreak + 1 : 1;
    stats.maxStreak = Math.max(stats.maxStreak, stats.currentStreak);
    stats.lastWinDay = currentGame.dayNumber;
  } else {
    stats.currentStreak = 0; // a loss resets the streak
  }
}

// The streak shown on screen: 0 if the player skipped a day since their last win
function getDisplayedStreak() {
  const stats = saveData.stats;
  const today = getDayNumber();
  const streakStillAlive = stats.lastWinDay === today || stats.lastWinDay === today - 1;
  return streakStillAlive ? stats.currentStreak : 0;
}


// drawing the screen

function renderEverything() {
  renderPuzzleLabel();
  renderClueBanner();
  renderLeaderboard();
  renderNextClueText();
  renderGuessDots();
  renderGuessHistory();
  renderEndPanel();
}

// Turns a day number into a calendar date like "November 17, 2026"
function formatPuzzleDate(dayNumber) {
  // setDate handles month ends and daylight saving changes for us
  const puzzleDate = new Date(LAUNCH_DATE.getFullYear(), LAUNCH_DATE.getMonth(), LAUNCH_DATE.getDate() + dayNumber);
  return puzzleDate.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

// "Puzzle November 17, 2026" or "Practice round"
function renderPuzzleLabel() {
  const labelText = currentGame.isPractice
    ? "Practice round"
    : "Puzzle " + formatPuzzleDate(currentGame.dayNumber);
  document.getElementById("puzzle-label").textContent = labelText;
  document.getElementById("mode-button").textContent = currentGame.isPractice
    ? "Back to today's puzzle"
    : "Practice";
}

// Year, winning score, tournament, course boxes
function renderClueBanner() {
  const tournament = currentGame.tournament;
  const visibility = getVisibility();

  setClueValue("clue-year", String(tournament.year), true);                    // always shown
  setClueValue("clue-winning-score", formatToPar(getWinner().toPar), true);    // always shown
  setClueValue("clue-tournament", tournament.tournament, visibility.showEvent);
  setClueValue("clue-course", tournament.course, visibility.showEvent);
}

// Fills one clue box, or shows a lock if it isn't unlocked yet
function setClueValue(elementId, valueText, isVisible) {
  const clueElement = document.getElementById(elementId);
  clueElement.textContent = isVisible ? valueText : "🔒 Locked";
  clueElement.classList.toggle("is-locked", !isVisible);
}

// Builds every leaderboard row
function renderLeaderboard() {
  const rowsContainer = document.getElementById("leaderboard-rows");
  rowsContainer.innerHTML = "";                       // clear old rows
  const visibility = getVisibility();

  currentGame.tournament.leaderboard.forEach((row, rowIndex) => {
    const isWinnerRow = rowIndex === 0;
    const isContender = !isWinnerRow && row.pos <= 4;  // places 2–4 (or tied for 1st)

    // Is this row fully revealed?
    let isRowVisible;
    if (isWinnerRow) isRowVisible = visibility.showWinner;
    else if (isContender) isRowVisible = visibility.showContenders;
    else isRowVisible = visibility.showLowerPlaces;

    const rowElement = makeElement("div", "leaderboard-row");
    rowElement.dataset.group = isWinnerRow ? "winner" : isContender ? "contenders" : "lower";
    if (isWinnerRow) {
      rowElement.classList.add("winner-row");
      if (currentGame.status === "won") rowElement.classList.add("is-solved");
    }

    // Column 1: place is always shown so you can see how many tied
    rowElement.appendChild(makeElement("span", "row-place", row.place));

    // Column 2: player name
    const nameCell = makeElement("span", "row-name");
    if (isRowVisible) {
      nameCell.textContent = row.player;
    } else if (isWinnerRow && visibility.showWinnerHint) {
      nameCell.appendChild(makeElement("span", "initials-hint", getInitials(row.player)));
    } else {
      nameCell.appendChild(makeElement("span", "hidden-cell hidden-name"));
    }
    rowElement.appendChild(nameCell);

    // Column 3: country (winner's country unlocks with the hint)
    const countryCell = makeElement("span", "row-country");
    const showCountry = isRowVisible || (isWinnerRow && visibility.showWinnerHint);
    if (showCountry) countryCell.textContent = row.country;
    else countryCell.appendChild(makeElement("span", "hidden-cell hidden-short"));
    rowElement.appendChild(countryCell);

    // Column 4: score (winner's score is a starting clue, so it's always shown)
    const scoreCell = makeElement("span", "row-score");
    if (isRowVisible || isWinnerRow) {
      scoreCell.textContent = formatToPar(row.toPar);
      scoreCell.classList.add(scoreColorClass(row.toPar));
    } else {
      scoreCell.appendChild(makeElement("span", "hidden-cell hidden-short"));
    }
    rowElement.appendChild(scoreCell);

    rowsContainer.appendChild(rowElement);
  });
}

// "Next wrong guess reveals: places 5–10"
function renderNextClueText() {
  const nextClueElement = document.getElementById("next-clue-text");
  const wrongGuessCount = countWrongGuesses();

  if (currentGame.status !== "playing") {
    nextClueElement.textContent = "";
  } else if (wrongGuessCount < CLUE_DESCRIPTIONS.length) {
    nextClueElement.textContent = "A wrong guess reveals " + CLUE_DESCRIPTIONS[wrongGuessCount] + ".";
  } else {
    nextClueElement.textContent = "Last guess. Every clue is showing.";
  }
}

// Five dots: red = wrong, green = right, white = unused
function renderGuessDots() {
  const dotsContainer = document.getElementById("guess-dots");
  dotsContainer.innerHTML = "";
  const winnerName = normalizeName(getWinner().player);

  for (let dotIndex = 0; dotIndex < MAX_GUESSES; dotIndex++) {
    const dot = makeElement("span", "guess-dot");
    const guess = currentGame.guesses[dotIndex];
    if (guess !== undefined) {
      dot.classList.add(normalizeName(guess) === winnerName ? "is-right" : "is-wrong");
    }
    dotsContainer.appendChild(dot);
  }
}

// List of guesses made so far
function renderGuessHistory() {
  const historyList = document.getElementById("guess-history");
  historyList.innerHTML = "";
  const winnerName = normalizeName(getWinner().player);

  currentGame.guesses.forEach((guess, guessIndex) => {
    const isCorrect = normalizeName(guess) === winnerName;
    const item = makeElement("li", isCorrect ? "is-correct" : "");
    item.appendChild(makeElement("span", "", guessIndex + 1 + ". " + guess));
    item.appendChild(makeElement("span", "", isCorrect ? "✅" : "❌"));
    historyList.appendChild(item);
  });
}

// Shows the result panel and hides the guess box when the game ends
function renderEndPanel() {
  const isFinished = currentGame.status !== "playing";
  document.getElementById("guess-section").hidden = isFinished;
  document.getElementById("end-panel").hidden = !isFinished;
  if (!isFinished) return;

  const winner = getWinner();
  const tournament = currentGame.tournament;
  const message =
    currentGame.status === "won"
      ? "Got it in " + currentGame.guesses.length + "! 🏆"
      : "The winner was " + winner.player + ".";

  document.getElementById("end-message").textContent = message;
  document.getElementById("end-note").textContent =
    tournament.year + " " + tournament.tournament + ". " + (tournament.note || "");
  // Share and stats are only meaningful for the daily puzzle
  document.getElementById("share-button").hidden = currentGame.isPractice;
  document.getElementById("end-stats-button").hidden = currentGame.isPractice;
}

// Flag emoji for each country code (England and Scotland have their own flags)
const COUNTRY_FLAGS = {
  USA: "🇺🇸", ENG: "🏴󠁧󠁢󠁥󠁮󠁧󠁿", SCO: "🏴󠁧󠁢󠁳󠁣󠁴󠁿", NIR: "🇬🇧", IRL: "🇮🇪", SWE: "🇸🇪", NOR: "🇳🇴",
  BEL: "🇧🇪", FRA: "🇫🇷", ESP: "🇪🇸", ITA: "🇮🇹", GER: "🇩🇪", AUS: "🇦🇺", JPN: "🇯🇵",
  KOR: "🇰🇷", CAN: "🇨🇦", RSA: "🇿🇦", COL: "🇨🇴", FIJ: "🇫🇯", CHI: "🇨🇱", MEX: "🇲🇽", ARG: "🇦🇷", DEN: "🇩🇰", TWN: "🇹🇼",
  CHN: "🇨🇳", IND: "🇮🇳", TTO: "🇹🇹", NZL: "🇳🇿", WAL: "🏴󠁧󠁢󠁷󠁬󠁳󠁿", FIN: "🇫🇮", AUT: "🇦🇹", ZIM: "🇿🇼", PAR: "🇵🇾", VEN: "🇻🇪",
};

// The pop-up card that reveals the winner when the game ends
function showRevealCard() {
  const winner = getWinner();
  const tournament = currentGame.tournament;
  const didWin = currentGame.status === "won";

  // Big circle with the winner's initials (gold ring for a win, gray for a loss)
  const avatar = document.getElementById("reveal-avatar");
  avatar.textContent = getInitials(winner.player).replace(/\./g, "").replace(/\s/g, "");
  avatar.classList.toggle("is-loss", !didWin);

  document.getElementById("reveal-label").textContent = didWin ? "You got it! 🏆" : "The answer was";
  document.getElementById("reveal-name").textContent = winner.player;

  const flag = COUNTRY_FLAGS[winner.country] || "";
  const countryName = COUNTRY_NAMES[winner.country] || winner.country;
  document.getElementById("reveal-details").textContent =
    flag + " " + countryName + " · " + tournament.year + " " + tournament.tournament + " · " + formatToPar(winner.toPar);

  // Restart the pop animation each time the card opens
  const card = document.querySelector(".reveal-card");
  card.classList.remove("is-popping");
  void card.offsetWidth;                 // forces the browser to notice the class was removed
  card.classList.add("is-popping");

  document.getElementById("reveal-modal").hidden = false;
}

// "Continue" closes the card; the daily puzzle then shows stats
function closeRevealCard() {
  document.getElementById("reveal-modal").hidden = true;
  if (!currentGame.isPractice) openStatsModal();
}

// Briefly highlights whatever the last wrong guess unlocked
function flashNewClue() {
  const wrongGuessCount = countWrongGuesses();
  const selectorsByStage = {
    1: '[data-group="lower"]',
    2: "#clue-tournament, #clue-course",
    3: '[data-group="contenders"]',
    4: '[data-group="winner"]',
  };
  const selector = selectorsByStage[wrongGuessCount];
  if (!selector) return;
  document.querySelectorAll(selector).forEach((element) => element.classList.add("just-revealed"));
}


// sharing

// Builds text like:  Golferty #12 3/5
//                    🟥🟥🟩
function buildShareText() {
  const winnerName = normalizeName(getWinner().player);
  const squares = currentGame.guesses
    .map((guess) => (normalizeName(guess) === winnerName ? "🟩" : "🟥"))
    .join("");
  const scoreText = currentGame.status === "won" ? currentGame.guesses.length : "X";
  return "Golferty #" + (currentGame.dayNumber + 1) + " " + scoreText + "/" + MAX_GUESSES + "\n" + squares;
}

async function shareResult() {
  const shareText = buildShareText();
  try {
    await navigator.clipboard.writeText(shareText);  // copy to clipboard
    showToast("Copied! Paste it in your group chat");
  } catch (error) {
    showToast(shareText);                             // clipboard blocked: show the text instead
  }
}


// stats pop-up

function openStatsModal() {
  const stats = saveData.stats;
  const winPercent = stats.played === 0 ? 0 : Math.round((stats.wins / stats.played) * 100);

  document.getElementById("stat-played").textContent = stats.played;
  document.getElementById("stat-win-percent").textContent = winPercent;
  document.getElementById("stat-current-streak").textContent = getDisplayedStreak();
  document.getElementById("stat-max-streak").textContent = stats.maxStreak;

  // Bar chart: one row per number of guesses
  const barsContainer = document.getElementById("distribution-bars");
  barsContainer.innerHTML = "";
  const biggestCount = Math.max(1, ...stats.distribution);           // avoid dividing by 0
  const todayResult = saveData.dailyResults[getDayNumber()];

  stats.distribution.forEach((winCount, slotIndex) => {
    const rowElement = makeElement("div", "distribution-row");
    rowElement.appendChild(makeElement("span", "", String(slotIndex + 1)));
    const bar = makeElement("span", "bar", String(winCount));
    bar.style.width = Math.max(8, (winCount / biggestCount) * 100) + "%";
    // Highlight the bar for today's win
    const wonTodayInThisMany =
      todayResult && todayResult.status === "won" && todayResult.guesses.length === slotIndex + 1;
    if (wonTodayInThisMany) bar.classList.add("is-today");
    rowElement.appendChild(bar);
    barsContainer.appendChild(rowElement);
  });

  updateCountdown();
  document.getElementById("stats-modal").hidden = false;
}

// "Next puzzle in 5h 12m"
function updateCountdown() {
  const now = new Date();
  const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const minutesLeft = Math.floor((nextMidnight - now) / 60000);
  const hours = Math.floor(minutesLeft / 60);
  const minutes = minutesLeft % 60;
  document.getElementById("countdown-text").textContent =
    "Next puzzle in " + hours + "h " + minutes + "m";
}


// autocomplete box

const guessInput = document.getElementById("guess-input");
const suggestionList = document.getElementById("suggestion-list");
let activeSuggestionIndex = -1; // which suggestion is highlighted by the arrow keys

// Redraws the dropdown under the input
function renderSuggestions() {
  const matchingNames = findMatchingNames(guessInput.value);
  suggestionList.innerHTML = "";
  activeSuggestionIndex = -1;

  if (matchingNames.length === 0) {
    suggestionList.hidden = true;
    return;
  }

  const guessedNames = currentGame.guesses.map(normalizeName);
  matchingNames.forEach((playerName) => {
    const item = makeElement("li", "", playerName);
    if (guessedNames.includes(normalizeName(playerName))) item.classList.add("is-already-guessed");
    // mousedown (not click) so it fires before the input loses focus
    item.addEventListener("mousedown", (event) => {
      event.preventDefault();
      guessInput.value = playerName;
      suggestionList.hidden = true;
      submitGuess(playerName);
    });
    suggestionList.appendChild(item);
  });
  suggestionList.hidden = false;
}

// Moves the highlight up or down with the arrow keys
function moveActiveSuggestion(direction) {
  const items = suggestionList.querySelectorAll("li");
  if (items.length === 0) return;
  activeSuggestionIndex = (activeSuggestionIndex + direction + items.length) % items.length;
  items.forEach((item, itemIndex) => item.classList.toggle("is-active", itemIndex === activeSuggestionIndex));
}

function clearGuessInput() {
  guessInput.value = "";
  suggestionList.hidden = true;
}

guessInput.addEventListener("input", () => {
  hideDidYouMean();        // typing again cancels any open "Did you mean…?"
  renderSuggestions();
});

guessInput.addEventListener("keydown", (event) => {
  if (event.key === "ArrowDown") { event.preventDefault(); moveActiveSuggestion(1); }
  else if (event.key === "ArrowUp") { event.preventDefault(); moveActiveSuggestion(-1); }
  else if (event.key === "Escape") { suggestionList.hidden = true; }
  else if (event.key === "Enter") {
    event.preventDefault();
    const items = suggestionList.querySelectorAll("li");
    // Use the highlighted suggestion, or the only one if there's just one
    if (activeSuggestionIndex >= 0) guessInput.value = items[activeSuggestionIndex].textContent;
    else if (items.length === 1) guessInput.value = items[0].textContent;
    submitGuess(guessInput.value);
  }
});

// Hide the dropdown when the input loses focus
guessInput.addEventListener("blur", () => (suggestionList.hidden = true));


// buttons

document.getElementById("guess-button").addEventListener("click", () => submitGuess(guessInput.value));
document.getElementById("share-button").addEventListener("click", shareResult);
document.getElementById("reveal-continue").addEventListener("click", closeRevealCard);
document.getElementById("stats-button").addEventListener("click", openStatsModal);
document.getElementById("end-stats-button").addEventListener("click", openStatsModal);
document.getElementById("help-button").addEventListener("click", () => {
  document.getElementById("help-modal").hidden = false;
});

// Switches between today's puzzle and a random practice round
document.getElementById("mode-button").addEventListener("click", () => {
  if (currentGame.isPractice) {
    startTodaysGame();
  } else {
    startPracticeGame();
  }
});

// Close buttons on pop-ups (each has data-close="id of its pop-up")
document.querySelectorAll(".modal-close").forEach((closeButton) => {
  closeButton.addEventListener("click", () => {
    document.getElementById(closeButton.dataset.close).hidden = true;
  });
});

// Clicking the dark area outside a pop-up also closes it
document.querySelectorAll(".modal").forEach((modal) => {
  modal.addEventListener("click", (event) => {
    if (event.target === modal) modal.hidden = true;
  });
});


// starting up

function startTodaysGame() {
  const todayNumber = getDayNumber();
  startGame(getTournamentForDay(todayNumber), false, todayNumber);
}

// Random tournament that isn't today's puzzle
function startPracticeGame() {
  const todaysTournament = getTournamentForDay(getDayNumber());
  const otherTournaments = TOURNAMENTS.filter((tournament) => tournament.id !== todaysTournament.id);
  const randomTournament = otherTournaments[Math.floor(Math.random() * otherTournaments.length)];
  startGame(randomTournament, true, null);
  clearGuessInput();
}

startTodaysGame();

// start page

// Fill in today's date and puzzle number on the start page
const startDateElement = document.getElementById("start-date");
const startPuzzleNumberElement = document.getElementById("start-puzzle-number");
startDateElement.textContent = new Date().toLocaleDateString("en-US", {
  month: "long", day: "numeric", year: "numeric",   // e.g. "November 18, 2026"
});
startPuzzleNumberElement.textContent = "No. " + (getDayNumber() + 1);

const playButton = document.getElementById("play-button");

// Play button: hide the start page, show the game
playButton.addEventListener("click", () => {
  document.getElementById("start-screen").hidden = true;
  document.getElementById("game-header").hidden = false;
  document.getElementById("game-area").hidden = false;
  document.getElementById("guess-input").focus();
});

// "How to play" on the start page opens the same pop-up as the ? button
document.getElementById("start-help-button").addEventListener("click", () => {
  document.getElementById("help-modal").hidden = false;
});

// TEMPORARY (testing only): home button goes back to the start page. Remove for the final version.
document.getElementById("home-button").addEventListener("click", () => {
  document.getElementById("start-screen").hidden = false;
  document.getElementById("game-header").hidden = true;
  document.getElementById("game-area").hidden = true;
});

// Log in button: placeholder until login is built
document.getElementById("login-button").addEventListener("click", () => {
  showToast("Log in is coming soon");
});

// Footer links: placeholders until those pages exist
document.querySelectorAll(".footer-link").forEach((footerLink) => {
  footerLink.addEventListener("click", () => {
    // Footer pages that have a real pop-up (the others are still placeholders)
    const popUpIds = { "About": "about-modal", "FAQ": "faq-modal", "Terms of Service": "terms-modal", "Privacy Policy": "privacy-modal", "Contact": "contact-modal" };
    const popUpId = popUpIds[footerLink.dataset.page];
    if (popUpId) {
      document.getElementById(popUpId).hidden = false;
      return;
    }
    showToast(footerLink.dataset.page + " is coming soon");
  });
});
