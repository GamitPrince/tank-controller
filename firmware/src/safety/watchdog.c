/* Watchdog supervisor logic (S-123, P1-25). See watchdog.h. */

#include "watchdog.h"

#include <errno.h>
#include <stddef.h>

int tank_watchdog_init(struct tank_watchdog *wd, uint32_t timeout_ms, int64_t now_ms)
{
	if ((wd == NULL) || (timeout_ms == 0U)) {
		return -EINVAL;
	}

	wd->armed = true;
	wd->timeout_ms = timeout_ms;
	wd->last_feed_ms = now_ms;

	return 0;
}

int tank_watchdog_feed(struct tank_watchdog *wd, int64_t now_ms)
{
	if (wd == NULL) {
		return -EINVAL;
	}
	if (!wd->armed) {
		return -EAGAIN;
	}

	wd->last_feed_ms = now_ms;

	return 0;
}

bool tank_watchdog_expired(const struct tank_watchdog *wd, int64_t now_ms)
{
	if ((wd == NULL) || !wd->armed) {
		return false;
	}

	return (now_ms - wd->last_feed_ms) >= (int64_t)wd->timeout_ms;
}

int64_t tank_watchdog_time_to_expiry(const struct tank_watchdog *wd, int64_t now_ms)
{
	if ((wd == NULL) || !wd->armed) {
		return -1;
	}

	const int64_t left = (int64_t)wd->timeout_ms - (now_ms - wd->last_feed_ms);

	return (left > 0) ? left : 0;
}
