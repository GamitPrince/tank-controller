/*
 * Sample the contacts every few milliseconds (S-170).
 * See contact_sampler.h for the behaviour.
 */

#include "contact_sampler.h"

#include <errno.h>

#include <zephyr/logging/log.h>
#include <zephyr/sys/util.h>

LOG_MODULE_REGISTER(tank_contacts);

#define SAMPLER_STACK_SIZE 2048
/* Above the scan service's 5, and so above the uplink and the network. */
#define SAMPLER_PRIORITY K_PRIO_PREEMPT(4)

K_THREAD_STACK_DEFINE(contact_sampler_stack, SAMPLER_STACK_SIZE);

static atomic_t sampler_running = ATOMIC_INIT(0);

static void sample_contact(struct tank_contact_sampler *s, size_t index, uint32_t now_ms)
{
	struct tank_level_switch *sw = &s->cfg.contacts[index];
	struct tank_level_switch_status before;
	struct tank_level_switch_status after;
	int err;

	(void)tank_level_switch_status(sw, now_ms, &before);
	err = s->cfg.sample(sw, now_ms);
	if (err != 0) {
		s->stats.errors++;
		if ((s->error_logged & BIT(index)) == 0U) {
			s->error_logged |= BIT(index);
			LOG_ERR("contact %u cannot be read (%d)", before.signal_id, err);
		}
		return;
	}
	(void)tank_level_switch_status(sw, now_ms, &after);
	if (after.state != before.state) {
		LOG_INF("contact %u is %u", after.signal_id,
			(after.state == TANK_SWITCH_ASSERTED) ? 1U : 0U);
	}
}

/* due says how often the period ended since the last round. */
static void sample_round(struct tank_contact_sampler *s, uint32_t due)
{
	uint32_t now_ms;

	(void)k_mutex_lock(s->cfg.lock, K_FOREVER);
	/* Taken under the lock, like the scan's time, so neither runs backwards. */
	now_ms = k_uptime_get_32();
	for (size_t i = 0U; i < s->cfg.count; i++) {
		sample_contact(s, i, now_ms);
	}
	(void)k_mutex_unlock(s->cfg.lock);
	if (s->stats.rounds > 0U) {
		s->stats.late += due - 1U;
		s->stats.longest_gap_ms = MAX(s->stats.longest_gap_ms, now_ms - s->last_round_ms);
	}
	s->last_round_ms = now_ms;
	s->stats.rounds++;
}

static void sampler_main(void *p1, void *p2, void *p3)
{
	struct tank_contact_sampler *s = p1;

	ARG_UNUSED(p2);
	ARG_UNUSED(p3);
	while (!atomic_get(&s->stopping)) {
		const uint32_t due = k_timer_status_sync(&s->timer);

		/* 0 when the timer was stopped. */
		if (due > 0U) {
			sample_round(s, due);
		}
	}
}

int tank_contact_sampler_start(struct tank_contact_sampler *s,
			       const struct tank_contact_sampler_config *cfg)
{
	if ((s == NULL) || (cfg == NULL) || (cfg->contacts == NULL) || (cfg->count == 0U) ||
	    (cfg->count > TANK_CONTACT_SAMPLER_MAX) || (cfg->lock == NULL) ||
	    (cfg->sample == NULL) || (cfg->period_ms == 0U)) {
		return -EINVAL;
	}
	if (!atomic_cas(&sampler_running, 0, 1)) {
		return -EALREADY;
	}
	*s = (struct tank_contact_sampler){.cfg = *cfg};
	k_timer_init(&s->timer, NULL, NULL);
	k_timer_start(&s->timer, K_NO_WAIT, K_MSEC(cfg->period_ms));
	s->tid = k_thread_create(&s->thread, contact_sampler_stack,
				 K_THREAD_STACK_SIZEOF(contact_sampler_stack), sampler_main, s,
				 NULL, NULL, SAMPLER_PRIORITY, 0, K_NO_WAIT);
	return 0;
}

int tank_contact_sampler_stop(struct tank_contact_sampler *s)
{
	if ((s == NULL) || (s->tid == NULL)) {
		return -EINVAL;
	}
	atomic_set(&s->stopping, 1);
	/* Also wakes the thread. */
	k_timer_stop(&s->timer);
	(void)k_thread_join(&s->thread, K_FOREVER);
	s->tid = NULL;
	atomic_set(&sampler_running, 0);
	return 0;
}

const struct tank_contact_sampler_stats *
tank_contact_sampler_stats(const struct tank_contact_sampler *s)
{
	return (s == NULL) ? NULL : &s->stats;
}
