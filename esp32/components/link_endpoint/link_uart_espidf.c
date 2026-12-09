/*
 * ESP-IDF UART transport for the FRDM link (S-148). See link_uart_espidf.h.
 *
 * Thin wrapper only: excluded from the host build and the coverage gate
 * (ADR-0006 decision 3).
 */

#include "link_uart_espidf.h"

#ifdef TANK_IOT_ESPIDF

#include <errno.h>

#include "driver/uart.h"
#include "freertos/FreeRTOS.h"

int tank_link_uart_init(void)
{
	const uart_config_t cfg = {
	    .baud_rate = TANK_LINK_UART_BAUD,
	    .data_bits = UART_DATA_8_BITS,
	    .parity = UART_PARITY_DISABLE,
	    .stop_bits = UART_STOP_BITS_1,
	    .flow_ctrl = UART_HW_FLOWCTRL_DISABLE,
	    .source_clk = UART_SCLK_DEFAULT,
	};

	if (uart_driver_install(TANK_LINK_UART_PORT, TANK_LINK_UART_RX_BUF, TANK_LINK_UART_TX_BUF,
				0, NULL, 0) != ESP_OK) {
		return -EIO;
	}
	if (uart_param_config(TANK_LINK_UART_PORT, &cfg) != ESP_OK) {
		return -EIO;
	}
	if (uart_set_pin(TANK_LINK_UART_PORT, TANK_LINK_UART_TX_GPIO, TANK_LINK_UART_RX_GPIO,
			 UART_PIN_NO_CHANGE, UART_PIN_NO_CHANGE) != ESP_OK) {
		return -EIO;
	}
	return 0;
}

int tank_link_uart_write(void *ctx, const uint8_t *bytes, size_t len)
{
	int written;

	(void)ctx;
	if (bytes == NULL) {
		return -EINVAL;
	}
	written = uart_write_bytes(TANK_LINK_UART_PORT, bytes, len);
	if (written < 0 || (size_t)written != len) {
		return -EIO;
	}
	return 0;
}

int tank_link_uart_read(uint8_t *buf, size_t len, uint32_t timeout_ms)
{
	int read;

	if (buf == NULL) {
		return -EINVAL;
	}
	read = uart_read_bytes(TANK_LINK_UART_PORT, buf, len, pdMS_TO_TICKS(timeout_ms));
	if (read < 0) {
		return -EIO;
	}
	return read;
}

#endif /* TANK_IOT_ESPIDF */
