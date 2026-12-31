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

  root.TM = {
    TIME_ZONE: TIME_ZONE,
    denverClock: denverClock,
    addDays: addDays,
    activeDate: activeDate,
    isReleased: isReleased,
    selectWorkout: selectWorkout,
  };
})(typeof window !== "undefined" ? window : globalThis);
