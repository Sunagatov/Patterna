package com.sunagatov.memora.backend.capture.store

import java.util.concurrent.ConcurrentHashMap
import org.springframework.context.annotation.Profile
import org.springframework.stereotype.Component

@Component
@Profile("!mongo")
class InMemoryFailureNotificationStore : FailureNotificationStore {

    private val delivered = ConcurrentHashMap.newKeySet<String>()

    override fun isDelivered(notificationId: String): Boolean =
        delivered.contains(notificationId)

    override fun markDelivered(notificationId: String) {
        delivered += notificationId
    }
}
