/*
 * Sample the contacts every few milliseconds (S-170).
 *
 * One thread gives every contact one sample per period, on a fixed grid, so
 * the debounce of level_switch.h sees steady samples. The thread is above the
 * scan service (S-059): writing the flash log must not delay a sample. It
 * polls and uses no interrupts, so a chattering contact cannot flood the
 * processor.
 *
 * A contact that cannot be sampled goes stale by itself, and the others go on.
 * Its error is logged once. Each confirmed change is logged with the signal ID
 * and the value the record carries (1 for alarm, running or open), so a
 * contact can be checked on the console.
 *
 * Read only: the thread takes samples and drives nothing. There is one thread,
 * so at most one sampler runs at a time.
 */

#ifndef TANK_APP_CONTACT_SAMPLER_H_
#define TANK_APP_CONTACT_SAMPLER_H_

#include <stddef.h>
#include <stdint.h>

#include <zephyr/kernel.h>

#include "level_switch.h"

/* One bit per contact remembers whose error was logged. */
#define TANK_CONTACT_SAMPLER_MAX 32U

/* Read one contact's input and give it the sample. Returns 0 or an error. */
typedef int (*tank_contact_sample_fn)(struct tank_level_switch *sw, uint32_t now_ms);

struct tank_contact_sampler_config {
	struct tank_level_switch *contacts;
	size_t count;
	/* Held while the contacts are sampled. Whoever reads them takes it too. */
	struct k_mutex *lock;
	tank_contact_sample_fn sample;
	uint32_t period_ms;
};

struct tank_contact_sampler_stats {
	uint32_t rounds;
	/* Samples that failed, over all contacts. */
	uint32_t errors;
	/* Rounds missed since the first one, because the thread ran late. */
	uint32_t late;
	/* The longest time between two rounds. */
	uint32_t longest_gap_ms;
};

/* Treat the fields as private; read the counters through stats. */
struct tank_contact_sampler {
	struct tank_contact_sampler_config cfg;
	struct k_thread thread;
	k_tid_t tid;
	struct k_timer timer;
	atomic_t stopping;
	uint32_t last_round_ms;
	uint32_t error_logged;
	struct tank_contact_sampler_stats stats;
};

/*
 * Start sampling: the first round at once, then one every period_ms. What cfg
 * points to must stay valid while it runs. Returns 0, -EINVAL, or -EALREADY
 * when a sampler is already running.
 */
int tank_contact_sampler_start(struct tank_contact_sampler *s,
			       const struct tank_contact_sampler_config *cfg);

/* Stop after the current round and wait for the thread to end. Returns 0, or
 * -EINVAL when s is not running.
 */
int tank_contact_sampler_stop(struct tank_contact_sampler *s);

/* The sampler's counters, or NULL when s is NULL. */
const struct tank_contact_sampler_stats *
tank_contact_sampler_stats(const struct tank_contact_sampler *s);

#endif /* TANK_APP_CONTACT_SAMPLER_H_ */
