# The shared framed link library (ADR-0004 decision 5) as an ESP-IDF
# component. The sources stay in shared/link-protocol/ (S-056), where the
# firmware job formats, tests and measures them; nothing is copied here.
set(LINK_DIR "${CMAKE_CURRENT_LIST_DIR}/../../../../shared/link-protocol")

idf_component_register(
	SRCS "${LINK_DIR}/link_frame.c"
	     "${LINK_DIR}/link_receiver.c"
	     "${LINK_DIR}/link_sender.c"
	INCLUDE_DIRS "${LINK_DIR}"
)
