/* See device_certs.h. */

#include "device_certs.h"

#include <errno.h>
#include <stdbool.h>
#include <string.h>

#include <mbedtls/pk.h>
#include <mbedtls/x509_crt.h>
#include <zephyr/drivers/flash.h>
#include <zephyr/sys/byteorder.h>
#include <zephyr/sys/crc.h>
#include <zephyr/sys/util.h>

#include "device_key.h"
#include "record_cbor.h" /* TANK_RECORD_DEV_ID_MAX */

#define FORMAT_VERSION 1U
#define VERSION_OFFSET 4U
#define DEVICE_LEN_OFFSET 8U
#define CA_LEN_OFFSET 12U
#define CRC_OFFSET 16U
#define ERASED_BYTE 0xFFU
#define SUBJECT_PREFIX "CN="
/* Room for a P-256 public key in DER. */
#define PUBLIC_KEY_DER_MAX 128U

static const uint8_t marker[] = {'T', 'K', 'C', 'T'};
static const uint8_t erased[] = {ERASED_BYTE, ERASED_BYTE, ERASED_BYTE, ERASED_BYTE};

static bool lengths_fit(size_t device_len, size_t ca_len, size_t size)
{
	const size_t room = MIN(size - TANK_DEVICE_CERTS_HEADER_LEN, TANK_DEVICE_CERTS_MAX);

	return device_len > 0U && ca_len > 0U && device_len <= room && ca_len <= room - device_len;
}

static int read_image(const struct device *flash, off_t offset, size_t size,
		      struct tank_device_certs *certs)
{
	uint8_t *image = certs->image;
	size_t body_len;
	uint32_t crc;

	if (size < TANK_DEVICE_CERTS_HEADER_LEN ||
	    flash_read(flash, offset, image, TANK_DEVICE_CERTS_HEADER_LEN) != 0) {
		return -EIO;
	}
	if (memcmp(image, erased, sizeof(erased)) == 0) {
		return -ENOENT;
	}
	certs->device_len = sys_get_le32(&image[DEVICE_LEN_OFFSET]);
	certs->ca_len = sys_get_le32(&image[CA_LEN_OFFSET]);
	if (memcmp(image, marker, sizeof(marker)) != 0 ||
	    sys_get_le32(&image[VERSION_OFFSET]) != FORMAT_VERSION ||
	    !lengths_fit(certs->device_len, certs->ca_len, size)) {
		return -EBADMSG;
	}
	body_len = certs->device_len + certs->ca_len;
	if (flash_read(flash, offset + (off_t)TANK_DEVICE_CERTS_HEADER_LEN,
		       &image[TANK_DEVICE_CERTS_HEADER_LEN], body_len) != 0) {
		return -EIO;
	}
	/*
	 * One call for the whole image. The FRDM's hardware CRC driver gives a
	 * wrong result when crc32_ieee_update() continues an earlier CRC.
	 */
	crc = sys_get_le32(&image[CRC_OFFSET]);
	sys_put_le32(0U, &image[CRC_OFFSET]);
	return (crc == crc32_ieee(image, TANK_DEVICE_CERTS_HEADER_LEN + body_len)) ? 0 : -EBADMSG;
}

static int check_name(const mbedtls_x509_crt *crt, const char *dev_id)
{
	const size_t prefix = sizeof(SUBJECT_PREFIX) - 1U;
	/* A longer name does not fit, which is also a mismatch. */
	char subject[sizeof(SUBJECT_PREFIX) + TANK_RECORD_DEV_ID_MAX];

	if (mbedtls_x509_dn_gets(subject, sizeof(subject), &crt->subject) <= 0 ||
	    strncmp(subject, SUBJECT_PREFIX, prefix) != 0 ||
	    strcmp(&subject[prefix], dev_id) != 0) {
		return -ENXIO;
	}
	return 0;
}

static int check_key(const mbedtls_x509_crt *crt)
{
	uint8_t der[PUBLIC_KEY_DER_MAX];
	mbedtls_pk_context pk;
	int len;

	mbedtls_pk_init(&pk);
	len = mbedtls_pk_wrap_psa(&pk, TANK_DEVICE_KEY_ID);
	if (len == 0) {
		len = mbedtls_pk_write_pubkey_der(&pk, der, sizeof(der));
	}
	mbedtls_pk_free(&pk);
	if (len <= 0) {
		return -EIO;
	}
	/* Mbed TLS writes the key at the end of the buffer. */
	if ((size_t)len != crt->pk_raw.len ||
	    memcmp(&der[sizeof(der) - (size_t)len], crt->pk_raw.p, crt->pk_raw.len) != 0) {
		return -EACCES;
	}
	return 0;
}

static int check_device_cert(const uint8_t *der, size_t len, const char *dev_id)
{
	mbedtls_x509_crt crt;
	int err = -EILSEQ;

	mbedtls_x509_crt_init(&crt);
	if (mbedtls_x509_crt_parse_der(&crt, der, len) == 0) {
		err = check_name(&crt, dev_id);
		if (err == 0) {
			err = check_key(&crt);
		}
	}
	mbedtls_x509_crt_free(&crt);
	return err;
}

static int check_ca_cert(const uint8_t *der, size_t len)
{
	mbedtls_x509_crt crt;
	int rc;

	mbedtls_x509_crt_init(&crt);
	rc = mbedtls_x509_crt_parse_der(&crt, der, len);
	mbedtls_x509_crt_free(&crt);
	return (rc == 0) ? 0 : -EILSEQ;
}

int tank_device_certs_load(const struct device *flash, off_t offset, size_t size,
			   const char *dev_id, struct tank_device_certs *certs)
{
	const uint8_t *device;
	const uint8_t *ca;
	int err;

	if (flash == NULL || dev_id == NULL || certs == NULL) {
		return -EINVAL;
	}
	certs->device = NULL;
	certs->ca = NULL;
	err = read_image(flash, offset, size, certs);
	if (err != 0) {
		return err;
	}
	device = &certs->image[TANK_DEVICE_CERTS_HEADER_LEN];
	ca = &device[certs->device_len];
	err = check_device_cert(device, certs->device_len, dev_id);
	if (err == 0) {
		err = check_ca_cert(ca, certs->ca_len);
	}
	if (err == 0) {
		certs->device = device;
		certs->ca = ca;
	}
	return err;
}

const char *tank_device_certs_reason(int err)
{
	switch (err) {
	case 0:
		return "usable";
	case -ENOENT:
		return "none loaded";
	case -EBADMSG:
		return "damaged";
	case -EILSEQ:
		return "a certificate cannot be read";
	case -ENXIO:
		return "for another device";
	case -EACCES:
		return "for another key";
	default:
		return "flash or key failure";
	}
}
