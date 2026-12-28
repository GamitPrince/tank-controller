/*
 * Boot the firmware application (S-060, P1-12, P1-14).
 * See tank_app.h for the behaviour.
 */

#include "tank_app.h"

#include <errno.h>

#include <zephyr/logging/log.h>

#include "alarm_input.h"
#include "equipment_status.h"
#include "link_sender.h"
#include "level_switch.h"
#include "loop_level.h"
#ifdef CONFIG_NETWORKING
#include "net_zephyr.h"
#endif
#include "product_temperature.h"
#include "tank_level_signals.h" /* TANK_SIGNAL_LIST_VERSION, generated */

LOG_MODULE_REGISTER(tank_app);

typedef size_t (*contact_count_fn)(void);
typedef const struct tank_level_switch_config *(*contact_at_fn)(size_t index);

static int init_levels(struct tank_app *app)
{
	const size_t n = tank_loop_level_config_count();

	if (n > TANK_APP_MAX_LEVELS) {
		return -ENOSPC;
	}
	for (size_t i = 0U; i < n; i++) {
		int err = tank_loop_level_init(&app->levels[i], tank_loop_level_config_at(i));

		if (err != 0) {
			return err;
		}
	}
	app->sources.levels = app->levels;
	app->sources.level_count = n;
	return 0;
}

static int init_temperatures(struct tank_app *app)
{
	const size_t n = tank_product_temperature_config_count();

	if (n > TANK_APP_MAX_TEMPERATURES) {
		return -ENOSPC;
	}
	for (size_t i = 0U; i < n; i++) {
		int err = tank_product_temperature_init(&app->temperatures[i],
							tank_product_temperature_config_at(i));

		if (err != 0) {
			return err;
		}
	}
	app->sources.temperatures = app->temperatures;
	app->sources.temperature_count = n;
	return 0;
}

/* Append one contact table after the contacts already set up. */
static int add_contacts(struct tank_app *app, contact_count_fn count, contact_at_fn at)
{
	const size_t n = count();

	if (app->sources.contact_count + n > TANK_APP_MAX_CONTACTS) {
		return -ENOSPC;
	}
	for (size_t i = 0U; i < n; i++) {
		int err = tank_level_switch_init(&app->contacts[app->sources.contact_count], at(i));

		if (err != 0) {
			return err;
		}
		app->sources.contact_count++;
	}
	return 0;
}

static int init_inputs(struct tank_app *app)
{
	int err = init_levels(app);

	if (err == 0) {
		err = init_temperatures(app);
	}
	app->sources.contacts = app->contacts;
	if (err == 0) {
		err =
		    add_contacts(app, tank_level_switch_config_count, tank_level_switch_config_at);
	}
	if (err == 0) {
		err = add_contacts(app, tank_alarm_input_config_count, tank_alarm_input_config_at);
	}
	if (err == 0) {
		err = add_contacts(app, tank_equipment_status_config_count,
				   tank_equipment_status_config_at);
	}
	if (err == 0) {
		LOG_INF("inputs: %u 4-20 mA, %u PT100, %u contacts",
			(unsigned int)app->sources.level_count,
			(unsigned int)app->sources.temperature_count,
			(unsigned int)app->sources.contact_count);
	}
	return err;
}

/* Name each boot step on the console, so a bench sees which one failed. */
static int boot_step(const char *name, int err)
{
	if (err != 0) {
		LOG_ERR("boot step %s FAILED (%d)", name, err);
	} else {
		LOG_INF("boot step %s ok", name);
	}
	return err;
}

/* The scan service's on_change: send a prompt change now (S-065, NFR-01). */
static void send_now(void *ctx)
{
	/* Before the uplink is up, or without one, there is nothing to wake. */
	(void)tank_uplink_service_kick(ctx);
}

static int start_scanning(struct tank_app *app, const struct tank_app_config *cfg)
{
	const struct tank_scan_service_inputs in = {.sources = &app->sources,
						    .bt = &app->bt,
						    .lock = &app->inputs_lock,
						    .log = &app->log,
						    .on_change = send_now,
						    .change_ctx = &app->forwarding};
	const struct tank_scan_service_config scan_cfg = {.period_ms = cfg->scan_period_ms,
							  .sl = TANK_SIGNAL_LIST_VERSION,
							  .watchdog_timeout_ms =
							      TANK_WATCHDOG_DEFAULT_TIMEOUT_MS};

	return tank_scan_service_start(&app->scan, &in, &scan_cfg);
}

static int start_sampling(struct tank_app *app, const struct tank_app_config *cfg)
{
	const struct tank_contact_sampler_config sampler_cfg = {.contacts = app->contacts,
								.count = app->sources.contact_count,
								.lock = &app->inputs_lock,
								.sample = cfg->sample_contact,
								.period_ms =
								    cfg->contact_period_ms};

	return tank_contact_sampler_start(&app->sampling, &sampler_cfg);
}

static int start_measuring(struct tank_app *app, const struct tank_app_config *cfg)
{
	const struct tank_temperature_sampler_config sampler_cfg = {
	    .sensors = app->temperatures,
	    .count = app->sources.temperature_count,
	    .lock = &app->inputs_lock,
	    .measure = cfg->measure_temperatures,
	    /* One round reads them all; the signal list gives them all one rate. */
	    .period_ms = app->temperatures[0].config.update_rate_ms};

	return tank_temperature_sampler_start(&app->measuring, &sampler_cfg);
}

static int start_gauging(struct tank_app *app, const struct tank_app_config *cfg)
{
	const struct tank_level_sampler_config sampler_cfg = {.levels = app->levels,
							      .count = app->sources.level_count,
							      .lock = &app->inputs_lock,
							      .measure = cfg->measure_loops,
							      .period_ms = cfg->loop_period_ms};

	return tank_level_sampler_start(&app->gauging, &sampler_cfg);
}

int tank_app_start_uplink(struct tank_app *app, tank_log_send_fn send_fn, void *ctx,
			  const struct tank_uplink_service_config *cfg)
{
	int err = -EINVAL;

	if ((app != NULL) && (app->scan.tid != NULL) && (send_fn != NULL) && (cfg != NULL)) {
		if (app->forwarding.tid != NULL) {
			return -EALREADY;
		}
		app->fw = (struct tank_log_forwarder){.log = &app->log,
						      .send_fn = send_fn,
						      .ctx = ctx,
						      .batch = app->batch,
						      .batch_cap = TANK_APP_UPLINK_BATCH};
		err = tank_uplink_service_start(&app->forwarding, &app->fw, cfg);
	}
	return boot_step("uplink thread", err);
}

static int start_esp32_uplink(struct tank_app *app, const struct tank_app_config *cfg)
{
	const struct tank_link_sender_config link_cfg = tank_link_sender_default_config();
	const struct tank_uplink_io io = {.write_fn = tank_esp32_uart_write,
					  .read_fn = tank_esp32_uart_read,
					  .now_fn = tank_esp32_uart_now,
					  .ctx = &app->uart};
	int err = tank_esp32_uart_init(&app->uart, cfg->esp32_uart);

	if (err == 0) {
		err = tank_uplink_init(&app->up, cfg->device_id, &link_cfg, &io);
	}
	if (err != 0) {
		return boot_step("ESP32 link", err);
	}
	return tank_app_start_uplink(app, tank_uplink_send, &app->up, &cfg->uplink);
}

#ifdef CONFIG_NETWORKING
static int start_network(struct tank_app *app)
{
	const struct tank_net_service_config net_cfg = {
	    .sync_interval_ms = CONFIG_TANK_SNTP_INTERVAL_MS, .poll_ms = CONFIG_TANK_NET_POLL_MS};
	int err = tank_net_service_init(&app->net, &net_cfg, &app->bt, &app->inputs_lock,
					tank_net_zephyr_ops(), NULL);

	if (err == 0) {
		err = tank_net_service_start(&app->net);
	}
	return boot_step("network thread", err);
}
#endif

static int first_error(int first, int second)
{
	return (first != 0) ? first : second;
}

int tank_app_start(struct tank_app *app, const struct tank_app_config *cfg)
{
	const struct tank_boot_time_config bt_cfg = {
	    .agreement_limit_ms = (cfg == NULL) ? 0U : cfg->clock_agreement_limit_ms};
	int err;

	if ((app == NULL) || (cfg == NULL) || (cfg->boot_id == NULL) ||
	    ((cfg->esp32_uart != NULL) && (cfg->device_id == NULL))) {
		return -EINVAL;
	}
	if (app->scan.tid != NULL) {
		/* Running: clearing it would pull the state from under its thread. */
		return -EALREADY;
	}
	*app = (struct tank_app){0};
	k_mutex_init(&app->inputs_lock);
	err = boot_step("inputs", init_inputs(app));
	if (err == 0) {
		err = boot_step("boot time", tank_boot_time_init(&app->bt, cfg->boot_id, &bt_cfg));
	}
	if (err == 0) {
		LOG_INF("flash log: offset 0x%x, %u bytes, %u byte sectors",
			(unsigned int)cfg->log.offset, (unsigned int)cfg->log.size,
			(unsigned int)cfg->log.sector_size);
		err = boot_step("flash log", tank_flash_log_mount(&app->log, &cfg->log));
	}
	if (err == 0) {
		err = boot_step("scan thread", start_scanning(app, cfg));
	}
	if (err != 0) {
		return err;
	}
	/* From here on, a step that fails does not stop the next one. */
	if (cfg->sample_contact != NULL) {
		err = boot_step("contact sampler", start_sampling(app, cfg));
	}
	if (cfg->measure_temperatures != NULL) {
		err = first_error(err, boot_step("temperature sampler", start_measuring(app, cfg)));
	}
	if (cfg->measure_loops != NULL) {
		err = first_error(err, boot_step("level sampler", start_gauging(app, cfg)));
	}
	if (cfg->esp32_uart != NULL) {
		err = first_error(err, start_esp32_uplink(app, cfg));
	}
#ifdef CONFIG_NETWORKING
	err = first_error(err, start_network(app));
#endif
	return err;
}

void tank_app_log_progress(const struct tank_app *app)
{
	const struct tank_scan_service_stats *s;
	const struct tank_contact_sampler_stats *c;
	const struct tank_temperature_sampler_stats *t;
	const struct tank_level_sampler_stats *l;
	const struct tank_uplink_service_stats *u;

	if (app == NULL) {
		return;
	}
	s = tank_scan_service_stats(&app->scan);
	LOG_INF("scans: %u logged, %u changed, %u skipped, %u build err, %u append err (last %d)",
		s->scans, s->changes, s->skipped, s->build_errors, s->append_errors, s->last_error);
	if (app->sampling.tid != NULL) {
		c = tank_contact_sampler_stats(&app->sampling);
		LOG_INF("contacts: %u rounds, %u late, longest gap %u ms, %u errors", c->rounds,
			c->late, c->longest_gap_ms, c->errors);
	}
	if (app->measuring.tid != NULL) {
		t = tank_temperature_sampler_stats(&app->measuring);
		LOG_INF("temperatures: %u rounds, %u late, longest round %u ms, %u faults",
			t->rounds, t->late, t->longest_round_ms, t->faults);
	}
	if (app->gauging.tid != NULL) {
		l = tank_level_sampler_stats(&app->gauging);
		LOG_INF("levels: %u rounds, %u late, longest round %u ms, %u faults", l->rounds,
			l->late, l->longest_round_ms, l->faults);
	}
	if (app->forwarding.tid == NULL) {
		return;
	}
	u = tank_uplink_service_stats(&app->forwarding);
	LOG_INF("uplink: %u polls, %u records delivered, %u errors (last %d)", u->polls,
		u->delivered, u->errors, u->last_error);
}

int tank_app_stop(struct tank_app *app)
{
	if (app == NULL) {
		return -EINVAL;
	}
#ifdef CONFIG_NETWORKING
	if (app->net.tid != NULL) {
		(void)tank_net_service_stop(&app->net);
	}
#endif
	if (app->forwarding.tid != NULL) {
		(void)tank_uplink_service_stop(&app->forwarding);
	}
	if (app->sampling.tid != NULL) {
		(void)tank_contact_sampler_stop(&app->sampling);
	}
	if (app->measuring.tid != NULL) {
		(void)tank_temperature_sampler_stop(&app->measuring);
	}
	if (app->gauging.tid != NULL) {
		(void)tank_level_sampler_stop(&app->gauging);
	}
	return tank_scan_service_stop(&app->scan);
}

const struct tank_scan_sources *tank_app_sources(const struct tank_app *app)
{
	return (app == NULL) ? NULL : &app->sources;
}
