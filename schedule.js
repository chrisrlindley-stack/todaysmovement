(function (root) {
  const TIME_ZONE = "America/Denver";
  const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

  function denverClock(date) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(date);

    const map = {};
    for (const part of parts) map[part.type] = part.value;

    let hour = Number(map.hour);
    if (hour === 24) hour = 0;

    return {
      date: map.year + "-" + map.month + "-" + map.day,
      hour: hour,
      minute: Number(map.minute),
    };
  }

  function addDays(isoDate, days) {
    const bits = isoDate.split("-").map(Number);
    const next = new Date(Date.UTC(bits[0], bits[1] - 1, bits[2] + days));
    return next.toISOString().slice(0, 10);
  }

  function activeDate(now, releaseHour) {
    const clock = denverClock(now || new Date());
    const hour = releaseHour == null ? 19 : releaseHour;
    if (clock.hour >= hour) return addDays(clock.date, 1);
    return clock.date;
  }

  function clean(value) {
    return typeof value === "string" ? value.trim() : "";
  }

  function isReleased(workout) {
    if (!workout) return false;
    if (clean(workout.mp4_url)) return true;
    return YOUTUBE_ID.test(clean(workout.youtube_id));
  }

  function sortedWorkouts(workouts) {
    return (workouts || [])
      .filter(function (item) {
        return item && typeof item.date === "string";
      })
      .slice()
      .sort(function (a, b) {
        return a.date.localeCompare(b.date);
      });
  }

  function selectWorkout(workouts, now, releaseHour) {
    const list = sortedWorkouts(workouts);
    if (!list.length) return null;

    const onDate = activeDate(now, releaseHour);
    let chosen = null;

    for (let i = 0; i < list.length; i += 1) {
      if (list[i].date === onDate) {
        chosen = list[i];
        break;
      }
    }

    if (!chosen) {
      for (let i = list.length - 1; i >= 0; i -= 1) {
        if (list[i].date <= onDate) {
          chosen = list[i];
          break;
        }
      }
    }

    if (!chosen) chosen = list[0];

    if (!isReleased(chosen)) {
      for (let i = list.length - 1; i >= 0; i -= 1) {
        if (list[i].date <= chosen.date && isReleased(list[i])) {
          return list[i];
        }
      }
    }

    return chosen;
  }


  const SITE = "https://todaysmovement.com/";
  const ORG = "https://www.vailhealthspan.com/#organization";

  function releaseTime(workout, releaseHour) {
    const explicit = clean(workout.upload_date);
    if (explicit) return explicit;
    if (workout.date === "2027-01-01") return "2026-12-31";
    const previous = addDays(workout.date, -1);
    const hour = releaseHour == null ? 19 : Number(releaseHour);
    const bits = previous.split("-").map(Number);
    const nominal = Date.UTC(bits[0], bits[1] - 1, bits[2], hour);
    for (const offset of [7, 6]) {
      const clock = denverClock(new Date(nominal + offset * 3600000));
      if (clock.date === previous && clock.hour === hour) {
        return previous + "T" + String(hour).padStart(2, "0") + ":00:00-0" + offset + ":00";
      }
    }
    return previous;
  }

  function dailyEntities(workout, releaseHour) {
    const label = clean(workout.day_label) || "Today's workout";
    const moves = workout.moves || [];
    const id = clean(workout.youtube_id);
    const mp4 = clean(workout.mp4_url);
    const absolute = function (value) { return new URL(value, SITE).href; };
    const publisher = { "@id": ORG };
    let video = null;
    let thumbnail = "";

    if (mp4) {
      thumbnail = absolute(clean(workout.poster_url) || "poster.jpg");
    } else if (YOUTUBE_ID.test(id) && id !== "TBD") {
      thumbnail = "https://i.ytimg.com/vi/" + encodeURIComponent(id) + "/maxresdefault.jpg";
    }

    if (thumbnail) {
      video = {
        "@type": "VideoObject",
        "@id": SITE + "#video",
        name: label + ": follow along workout at home",
        description: label + " from Vail Healthspan. A coach picked these simple moves: " +
          moves.map(function (move) { return clean(move.name); }).join(", ") +
          ". Do them at home, at your own pace.",
        thumbnailUrl: [thumbnail],
        uploadDate: releaseTime(workout, releaseHour),
        embedUrl: mp4 ? SITE : "https://www.youtube.com/embed/" + encodeURIComponent(id),
        contentUrl: mp4 ? absolute(mp4) : "https://www.youtube.com/shorts/" + encodeURIComponent(id),
        inLanguage: "en",
        isAccessibleForFree: true,
        creator: publisher,
        publisher: publisher
      };
      if (mp4) delete video.embedUrl;
    }

    const plan = {
      "@type": ["ExercisePlan", "HowTo"],
      "@id": SITE + "#workout",
      name: label,
      description: "Simple bodyweight moves at home, with little or no equipment. It is easy to start, and no experience is needed. Go at your own pace.",
      exerciseType: "Bodyweight exercise",
      url: SITE,
      inLanguage: "en",
      isAccessibleForFree: true,
      author: publisher,
      step: moves.map(function (move, index) {
        const name = clean(move.name);
        const reps = clean(move.sets_reps);
        return {
          "@type": "HowToStep",
          position: index + 1,
          name: name,
          text: reps ? name + ": " + reps : name
        };
      })
    };
    if (video) plan.video = { "@id": video["@id"] };
    return video ? [video, plan] : [plan];
  }

  function updateDailyGraph(graph, workout, releaseHour) {
    const daily = dailyEntities(workout, releaseHour);
    const video = daily.find(function (item) { return item["@type"] === "VideoObject"; });
    graph["@graph"] = graph["@graph"].filter(function (item) {
      return item["@id"] !== SITE + "#video" && item["@id"] !== SITE + "#workout";
    });
    graph["@graph"].forEach(function (item) {
      if (item["@id"] === SITE + "#webpage") {
        delete item.video;
        item.mainEntity = { "@id": SITE + "#workout" };
        if (video) item.video = { "@id": SITE + "#video" };
      }
    });
    graph["@graph"] = graph["@graph"].concat(daily);
    return graph;
  }

  root.TM = {
    TIME_ZONE: TIME_ZONE,
    denverClock: denverClock,
    addDays: addDays,
    activeDate: activeDate,
    isReleased: isReleased,
    selectWorkout: selectWorkout,
    dailyEntities: dailyEntities,
    updateDailyGraph: updateDailyGraph,
  };
})(typeof window !== "undefined" ? window : globalThis);
