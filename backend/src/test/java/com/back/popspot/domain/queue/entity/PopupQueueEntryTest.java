package com.back.popspot.domain.queue.entity;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * PopupQueueEntry dedup_key 형식·admit() 단위 테스트 (Spring 컨텍스트 없이).
 */
class PopupQueueEntryTest {

    private static final Long POPUP_ID = 7L;
    private static final Long USER_ID = 42L;

    @Test
    @DisplayName("dedupKeyOf(p, u) 는 waiting(u, p, seq) 가 채운 dedup_key 와 같다")
    void dedupKeyOf_waiting_팩토리와_같은_값() {
        PopupQueueEntry entry = PopupQueueEntry.waiting(USER_ID, POPUP_ID, 1L);

        assertThat(PopupQueueEntry.dedupKeyOf(POPUP_ID, USER_ID)).isEqualTo(entry.getDedupKey());
    }

    @Test
    @DisplayName("admit() → status ADMITTED, dedup_key NULL")
    void admit_상태_ADMITTED_dedupKey_null() {
        PopupQueueEntry entry = PopupQueueEntry.waiting(USER_ID, POPUP_ID, 1L);

        entry.admit();

        assertThat(entry.getStatus()).isEqualTo(QueueEntryStatus.ADMITTED);
        assertThat(entry.getDedupKey()).isNull();
    }
}
