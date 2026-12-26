/*
 * The key that encrypts what PSA stores in flash, above all the device's
 * private key (S-174, ADR-0005 decision 1).
 *
 * It is made from a secret that the MCXN947's boot ROM puts into its security
 * block (ELS) at every start. Software can derive from that secret but not
 * read it, and NXP makes it different in every chip. So a copy of the flash
 * is of no use without the chip. Zephyr's own choice, a key made from the
 * public device ID, gives no such protection.
 *
 * It does not protect against someone with a debugger or with changed firmware
 * on this chip. That needs the locked debug port and signed boot (ADR-0005
 * decision 8).
 *
 * There is nothing to call here. Zephyr's secure storage calls
 * secure_storage_its_transform_aead_get_key(), which chip_storage_key.c
 * defines, when
 * CONFIG_SECURE_STORAGE_ITS_TRANSFORM_AEAD_KEY_PROVIDER_CUSTOM is set.
 */

#ifndef TANK_HARDWARE_CHIP_STORAGE_KEY_H_
#define TANK_HARDWARE_CHIP_STORAGE_KEY_H_

#include <stdint.h>

/*
 * NEVER CHANGE THESE THREE once a unit has made its device key: every one of
 * them goes into the storage key, and with another storage key a unit cannot
 * open its device key any more. The same goes for the message in
 * chip_storage_key.c.
 */

/* Where the boot ROM puts the chip's secret. */
#define TANK_CHIP_SECRET_SLOT 0U
/* 11 characters and the NUL: the 12 bytes that the ELS takes. */
#define TANK_CHIP_STORAGE_KEY_LABEL "tank-its-v1"
/*
 * The ELS mixes the state of the chip into a derived key, except for the bits
 * set here. Measured on the board: without this the key changes when the
 * state counter moves on, or when NXP's code for wrapped keys has run.
 */
#define TANK_CHIP_STORAGE_KEY_KDF_MASK UINT32_MAX

#endif /* TANK_HARDWARE_CHIP_STORAGE_KEY_H_ */
