/*
 * ESP-IDF UART transport for the FRDM-to-ESP32 link (S-148; ADR-0004
 * decision 4).
 *
 * A thin wrapper over ESP-IDF's UART driver: it only moves bytes between the
 * driver and tank_link_endpoint. It carries no protocol logic, so it is
 * excluded from the host build and the 80% coverage gate (ADR-0006 decision
 * 3) and is covered by the bench test instead.
 *
 * Bench wiring, confirmed 2026-12-09 (S-148):
 *   ESP32 J6 pin 7  GPIO4 TX  -> FRDM Arduino D0 (P4_3, LPUART2 RX)
 *   ESP32 J6 pin 9  GPIO5 RX  <- FRDM Arduino D1 (P4_2, LPUART2 TX)
 *   ESP32 J6 pin 41 GND       -- FRDM GND (shared; also the 3V3 feed return)
 */

#ifndef TANK_ESP32_LINK_UART_ESPIDF_H_
#define TANK_ESP32_LINK_UART_ESPIDF_H_

#ifdef TANK_IOT_ESPIDF

#include <stddef.h>
#include <stdint.h>

/* The FRDM's link speed (S-048); both ends must agree. */
#define TANK_LINK_UART_BAUD 115200
/* UART1: UART0 is the USB console and UART2 is left for the A7672S. */
#define TANK_LINK_UART_PORT 1
#define TANK_LINK_UART_TX_GPIO 4
#define TANK_LINK_UART_RX_GPIO 5
/* One whole record frame fits in the driver's ring buffer. */
#define TANK_LINK_UART_RX_BUF 2048
#define TANK_LINK_UART_TX_BUF 2048

/* Installs the UART driver on the link port. Returns 0 or a negative errno. */
int tank_link_uart_init(void);

/*
 * The endpoint's write_fn: writes a whole frame. ctx is unused. Returns 0, or
 * -EIO when the driver accepted fewer bytes than asked.
 */
int tank_link_uart_write(void *ctx, const uint8_t *bytes, size_t len);

/*
 * Reads up to len bytes, waiting at most timeout_ms. Returns the number read
 * (0 on timeout) or a negative errno.
 */
int tank_link_uart_read(uint8_t *buf, size_t len, uint32_t timeout_ms);

#endif /* TANK_IOT_ESPIDF */

#endif /* TANK_ESP32_LINK_UART_ESPIDF_H_ */
