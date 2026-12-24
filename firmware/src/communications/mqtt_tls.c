/* See mqtt_tls.h: not built or exercised by the unit tests. */

#include "mqtt_tls.h"

#include <errno.h>
#include <stdio.h>
#include <string.h>
#include <time.h>

#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>
#include <zephyr/net/tls_credentials.h>
#include <zephyr/sys/clock.h>

#include "device_key.h"

LOG_MODULE_REGISTER(tank_mqtt_tls);

#define SEC_TAG 1
#define CONNACK_TIMEOUT_MS 10000
#define SEND_TIMEOUT_S 10
/* 1 Jan 2026. An unset clock starts at 1970. */
#define CLOCK_SET_AFTER_S 1767225600
#define PORT_TEXT_LEN sizeof("65535")

static const sec_tag_t sec_tags[] = {SEC_TAG};

int tank_mqtt_tls_init(struct tank_mqtt_tls *tls, const struct tank_mqtt_tls_config *cfg)
{
	static const psa_key_id_t key_id = TANK_DEVICE_KEY_ID;
	int err;

	if (tls == NULL || cfg == NULL || cfg->host == NULL || cfg->dev_id == NULL ||
	    cfg->certs == NULL || cfg->certs->ca == NULL) {
		return -EINVAL;
	}
	*tls = (struct tank_mqtt_tls){.cfg = *cfg};
	err = tls_credential_add(SEC_TAG, TLS_CREDENTIAL_CA_CERTIFICATE, cfg->certs->ca,
				 cfg->certs->ca_len);
	if (err == 0) {
		err = tls_credential_add(SEC_TAG, TLS_CREDENTIAL_PUBLIC_CERTIFICATE,
					 cfg->certs->device, cfg->certs->device_len);
	}
	if (err == 0) {
		err = tls_credential_add(SEC_TAG, TLS_CREDENTIAL_PRIVATE_KEY_PSA, &key_id,
					 sizeof(key_id));
	}
	return err;
}

static void on_event(struct mqtt_client *client, const struct mqtt_evt *evt)
{
	struct tank_mqtt_tls *tls = CONTAINER_OF(client, struct tank_mqtt_tls, client);

	if (evt->type == MQTT_EVT_CONNACK) {
		tls->answered = true;
		tls->accepted = (evt->result == 0) &&
				(evt->param.connack.return_code == MQTT_CONNECTION_ACCEPTED);
	} else if (evt->type == MQTT_EVT_PUBACK && evt->result == 0) {
		tls->acked = true;
		tls->acked_id = evt->param.puback.message_id;
	}
}

/* Handle one packet, waiting for it until end. -EAGAIN when none came. */
static int receive(struct tank_mqtt_tls *tls, k_timepoint_t end)
{
	const k_timeout_t left = sys_timepoint_timeout(end);
	struct zsock_pollfd fd = {.fd = tls->client.transport.tls.sock, .events = ZSOCK_POLLIN};
	const int rc = zsock_poll(&fd, 1, (int)k_ticks_to_ms_ceil32(left.ticks));

	if (rc == 0) {
		return -EAGAIN;
	}
	return (rc < 0) ? -errno : mqtt_input(&tls->client);
}

static bool clock_is_set(void)
{
	struct timespec now;

	return sys_clock_gettime(SYS_CLOCK_REALTIME, &now) == 0 && now.tv_sec > CLOCK_SET_AFTER_S;
}

static int find_broker(struct tank_mqtt_tls *tls)
{
	const struct zsock_addrinfo hints = {.ai_family = NET_AF_INET,
					     .ai_socktype = NET_SOCK_STREAM};
	struct zsock_addrinfo *found;
	char port[PORT_TEXT_LEN];

	(void)snprintf(port, sizeof(port), "%u", tls->cfg.port);
	if (zsock_getaddrinfo(tls->cfg.host, port, &hints, &found) != 0) {
		return -EHOSTUNREACH;
	}
	memcpy(&tls->broker, found->ai_addr, found->ai_addrlen);
	zsock_freeaddrinfo(found);
	return 0;
}

static void set_up_client(struct tank_mqtt_tls *tls)
{
	struct mqtt_client *client = &tls->client;
	struct mqtt_sec_config *sec = &client->transport.tls.config;

	mqtt_client_init(client);
	client->broker = &tls->broker;
	client->evt_cb = on_event;
	client->client_id.utf8 = (const uint8_t *)tls->cfg.dev_id;
	client->client_id.size = strlen(tls->cfg.dev_id);
	client->protocol_version = MQTT_VERSION_3_1_1;
	client->rx_buf = tls->rx;
	client->rx_buf_size = sizeof(tls->rx);
	client->tx_buf = tls->tx;
	client->tx_buf_size = sizeof(tls->tx);
	client->transport.type = MQTT_TRANSPORT_SECURE;
	sec->peer_verify = ZSOCK_TLS_PEER_VERIFY_REQUIRED;
	sec->sec_tag_list = sec_tags;
	sec->sec_tag_count = ARRAY_SIZE(sec_tags);
	sec->hostname = tls->cfg.host;
}

/* A message is sent in several small writes, and only one is under way at a
 * time. Without TCP_NODELAY each waits for the broker's delayed TCP reply. */
static int set_up_socket(int sock)
{
	const struct zsock_timeval limit = {.tv_sec = SEND_TIMEOUT_S};
	const int on = 1;

	if (zsock_setsockopt(sock, ZSOCK_SOL_SOCKET, ZSOCK_SO_SNDTIMEO, &limit, sizeof(limit)) !=
		0 ||
	    zsock_setsockopt(sock, NET_IPPROTO_TCP, ZSOCK_TCP_NODELAY, &on, sizeof(on)) != 0) {
		return -errno;
	}
	return 0;
}

static int open_session(struct tank_mqtt_tls *tls)
{
	const k_timepoint_t end = sys_timepoint_calc(K_MSEC(CONNACK_TIMEOUT_MS));
	int err;

	tls->answered = false;
	tls->accepted = false;
	tls->acked = false;
	set_up_client(tls);
	err = mqtt_connect(&tls->client);
	if (err != 0) {
		return err;
	}
	err = set_up_socket(tls->client.transport.tls.sock);
	while (err == 0 && !tls->answered) {
		err = receive(tls, end);
	}
	if (err == 0 && !tls->accepted) {
		err = -EACCES;
	}
	if (err != 0) {
		(void)mqtt_abort(&tls->client);
	}
	return err;
}

/* Say why once, not at every retry of a long outage. */
static void report(struct tank_mqtt_tls *tls, int err)
{
	if (err == 0) {
		LOG_INF("connected to the broker");
	} else if (err != tls->last_error) {
		LOG_WRN("no broker connection (%d)%s", err,
			(err == -ENODATA) ? ": the clock is not set yet" : "");
	}
	tls->last_error = err;
}

static int connect_broker(void *ctx)
{
	struct tank_mqtt_tls *tls = ctx;
	int err = clock_is_set() ? find_broker(tls) : -ENODATA;

	if (err == 0) {
		err = open_session(tls);
	}
	report(tls, err);
	return err;
}

static int publish(void *ctx, const char *topic, const uint8_t *payload, size_t len,
		   uint16_t msg_id)
{
	struct tank_mqtt_tls *tls = ctx;
	const struct mqtt_publish_param msg = {
	    .message = {.topic = {.topic = {.utf8 = (const uint8_t *)topic, .size = strlen(topic)},
				  .qos = MQTT_QOS_1_AT_LEAST_ONCE},
			.payload = {.data = (uint8_t *)payload, .len = len}},
	    .message_id = msg_id};

	return mqtt_publish(&tls->client, &msg);
}

static int wait_puback(void *ctx, uint16_t *msg_id, uint32_t timeout_ms)
{
	struct tank_mqtt_tls *tls = ctx;
	const k_timepoint_t end = sys_timepoint_calc(K_MSEC(timeout_ms));
	int err = 0;

	while (err == 0 && !tls->acked) {
		err = receive(tls, end);
	}
	if (err == 0) {
		tls->acked = false;
		*msg_id = tls->acked_id;
	}
	return err;
}

static void disconnect(void *ctx)
{
	struct tank_mqtt_tls *tls = ctx;

	LOG_INF("broker connection closed");
	(void)mqtt_abort(&tls->client);
}

static uint32_t now_ms(void *ctx)
{
	ARG_UNUSED(ctx);
	return k_uptime_get_32();
}

const struct tank_mqtt_ops *tank_mqtt_tls_ops(void)
{
	static const struct tank_mqtt_ops ops = {.connect = connect_broker,
						 .publish = publish,
						 .wait_puback = wait_puback,
						 .disconnect = disconnect,
						 .now_ms = now_ms};

	return &ops;
}
