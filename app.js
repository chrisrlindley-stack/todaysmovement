(function () {
  const player = document.getElementById("player");
  const playButton = document.getElementById("play");
  const dayLabel = document.getElementById("day-label");
  const movesList = document.getElementById("moves");
  const shieldLine = document.getElementById("shield");

  let current = null;
  let started = false;

  function text(value) {
    return typeof value === "string" ? value.trim() : "";
  }

  function renderMoves(moves) {
    movesList.replaceChildren();
    (moves || []).forEach(function (move, index) {
      const item = document.createElement("li");
      const number = document.createElement("span");
      number.className = "move-number";
      number.textContent = String(index + 1);
      const body = document.createElement("span");
      body.className = "move-body";
      const name = document.createElement("span");
      name.className = "move-name";
      name.textContent = text(move.name);
      const reps = document.createElement("span");
      reps.className = "move-reps";
      reps.textContent = text(move.sets_reps);
      body.append(name, reps);
      item.append(number, body);
      movesList.append(item);
    });
  }

  function posterCandidates(workout) {
    const candidates = [];
    const custom = text(workout.poster_url);
    const id = text(workout.youtube_id);
    if (custom) candidates.push(custom);
    if (id && id !== "TBD" && /^[A-Za-z0-9_-]{11}$/.test(id)) {
      const base = "https://i.ytimg.com/vi/" + encodeURIComponent(id) + "/";
      candidates.push(base + "maxresdefault.jpg", base + "hqdefault.jpg");
    }
    if (!candidates.includes("poster.jpg")) candidates.push("poster.jpg");
    return candidates;
  }

  function showPoster(candidates) {
    const image = playButton.querySelector("img");
    if (!image) return;
    let index = 0;

    function next() {
      image.style.visibility = "hidden";
      index += 1;
      if (index < candidates.length) {
        image.src = candidates[index];
      } else {
        image.removeAttribute("src");
      }
    }

    image.onerror = next;
    image.onload = function () {
      const source = candidates[index];
      // A missing YouTube thumbnail can load as a 120x90 placeholder.
      if (source.indexOf("https://i.ytimg.com/") === 0 && image.naturalWidth <= 120) {
        next();
        return;
      }
      image.style.visibility = "";
    };
    image.style.visibility = "hidden";
    image.src = candidates[0];
  }

  function renderStructuredData(workout, releaseHour) {
    const script = document.getElementById("daily-schema");
    if (!script) return;
    try {
      const graph = JSON.parse(script.textContent);
      script.textContent = JSON.stringify(
        TM.updateDailyGraph(graph, workout, releaseHour)
      ).replace(/</g, String.fromCharCode(92) + "u003c");
    } catch (error) {
      // Search metadata should never prevent the workout from showing.
    }
  }

  function render(workout) {
    current = workout;
    started = false;
    dayLabel.textContent = text(workout.day_label) || "Today's workout";
    renderMoves(workout.moves);
    const shield = text(workout.shield);
    const line = text(workout.closing_line);
    shieldLine.textContent = shield
      ? "Today's shield: " + shield + ". " + line
      : line;

    showPoster(posterCandidates(workout));
    playButton.hidden = false;
    const existing = player.querySelector("iframe, video");
    if (existing) existing.remove();
  }

  function startYoutube(id) {
    const frame = document.createElement("iframe");
    frame.src =
      "https://www.youtube-nocookie.com/embed/" +
      encodeURIComponent(id) +
      "?autoplay=1&rel=0&modestbranding=1&playsinline=1";
    frame.title = "Today's workout video";
    frame.allow =
      "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
    frame.allowFullscreen = true;
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    frame.setAttribute("width", "100%");
    frame.setAttribute("height", "100%");
    playButton.hidden = true;
    player.append(frame);
  }

  function startMp4(url, poster) {
    const video = document.createElement("video");
    video.src = url;
    video.poster = poster || "poster.jpg";
    video.controls = true;
    video.playsInline = true;
    video.setAttribute("playsinline", "");
    video.setAttribute("webkit-playsinline", "");
    video.preload = "metadata";
    playButton.hidden = true;
    player.append(video);
    const playAttempt = video.play();
    if (playAttempt && typeof playAttempt.catch === "function") {
      playAttempt.catch(function () {});
    }
  }

  function startPlayback() {
    if (!current || started) return;
    started = true;
    const mp4 = text(current.mp4_url);
    if (mp4) {
      startMp4(mp4, text(current.poster_url));
      return;
    }
    const id = text(current.youtube_id);
    if (/^[A-Za-z0-9_-]{11}$/.test(id)) {
      startYoutube(id);
      return;
    }
    started = false;
  }

  playButton.addEventListener("click", startPlayback);

  fetch("workouts.json", { cache: "no-cache" })
    .then(function (response) {
      if (!response.ok) throw new Error("Could not load workouts");
      return response.json();
    })
    .then(function (data) {
      const workout = TM.selectWorkout(
        data.workouts,
        new Date(),
        data.release_hour
      );
      if (workout) {
        render(workout);
        renderStructuredData(workout, data.release_hour);
      }
      else showPoster(["poster.jpg"]);
    })
    .catch(function () {
      // The page already shows Day 1 if the data file cannot load.
      showPoster(["poster.jpg"]);
    });
})();

(function () {
  const form = document.getElementById("signup-form");
  if (!form) return;
  const input = document.getElementById("signup-email");
  const button = document.getElementById("signup-submit");
  const status = document.getElementById("signup-status");
  let pending = false;

  form.addEventListener("submit", function (event) {
    if (!window.fetch || !window.URLSearchParams) return;
    event.preventDefault();
    if (pending || !form.reportValidity()) return;

    const body = new URLSearchParams();
    body.set(input.name, input.value.trim());
    pending = true;
    button.disabled = true;
    button.textContent = "Sending...";
    status.textContent = "";
    form.setAttribute("aria-busy", "true");

    fetch(form.action, {
      method: "POST",
      mode: "no-cors",
      credentials: "omit",
      body: body
    })
      .then(function () {
        form.hidden = true;
        status.textContent = "You're in! Check your inbox to confirm.";
        status.focus({ preventScroll: true });
      })
      .catch(function () {
        status.textContent = "We couldn't send your signup. Check your connection and try again.";
      })
      .finally(function () {
        pending = false;
        button.disabled = false;
        button.textContent = "Send me the workout";
        form.removeAttribute("aria-busy");
      });
  });
})();
