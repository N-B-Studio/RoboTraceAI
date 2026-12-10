
#include <Arduino.h>
#include <WiFi.h>

#include <micro_ros_platformio.h>

#include <rcl/rcl.h>
#include <rclc/rclc.h>
#include <rmw_microros/rmw_microros.h>

#include <std_msgs/msg/string.h>

#include <esp_timer.h>
#include <esp_system.h>

#include <math.h>
#include <inttypes.h>
#include <string.h>

#include "config.h"

// ==================================================
// 1. ROS 2 entities
// ==================================================

rcl_allocator_t allocator;
rclc_support_t support;
rcl_node_t node;

rcl_publisher_t heartbeatPublisher;
rcl_publisher_t statusPublisher;
rcl_publisher_t imuPublisher;

// ==================================================
// 2. Device identity
// ==================================================

char bootId[40];

uint64_t heartbeatSequence = 0;
uint64_t statusSequence = 0;
uint64_t imuSequence = 0;

uint64_t publishErrors = 0;

uint64_t nextHeartbeatUs = 0;
uint64_t nextStatusUs = 0;
uint64_t nextImuUs = 0;

constexpr uint64_t HEARTBEAT_PERIOD_US =
    1000000ULL / HEARTBEAT_HZ;

constexpr uint64_t STATUS_PERIOD_US =
    1000000ULL / STATUS_HZ;

constexpr uint64_t IMU_PERIOD_US =
    1000000ULL / IMU_HZ;

// Wi-Fi credentials
char wifiSsid[] = WIFI_SSID;
char wifiPassword[] = WIFI_PASSWORD;

IPAddress agentIp(
    AGENT_IP_A,
    AGENT_IP_B,
    AGENT_IP_C,
    AGENT_IP_D
);

// ==================================================
// 3. Utilities
// ==================================================

uint64_t deviceTimeUs()
{
    return static_cast<uint64_t>(esp_timer_get_time());
}

void generateBootId()
{
    snprintf(
        bootId,
        sizeof(bootId),
        "%08" PRIx32 "-%08" PRIx32 "-%08" PRIx32 "-%08" PRIx32,
        esp_random(),
        esp_random(),
        esp_random(),
        esp_random()
    );
}

void checkRcl(rcl_ret_t result, const char* operation)
{
    if (result == RCL_RET_OK)
    {
        return;
    }

    Serial.printf(
        "ROS ERROR: %s, code=%d\n",
        operation,
        static_cast<int>(result)
    );

    // POC: fail fast instead of continuing
    // with invalid ROS entities.
    delay(3000);
    ESP.restart();
}

// Approximately Gaussian noise using Box-Muller.
float gaussianNoise(float sigma)
{
    float u1 =
        (static_cast<float>(esp_random()) + 1.0f)
        / 4294967297.0f;

    float u2 =
        static_cast<float>(esp_random())
        / 4294967296.0f;

    return sigma
        * sqrtf(-2.0f * logf(u1))
        * cosf(6.2831853f * u2);
}

// ==================================================
// 4. JSON serialization and publishing
// ==================================================

bool publishTelemetry(
    rcl_publisher_t* publisher,
    const char* stream,
    uint64_t sequence,
    uint64_t timestampUs,
    const char* payload
)
{
    char buffer[640];

    int length = snprintf(
        buffer,
        sizeof(buffer),
        "{"
        "\"schemaVersion\":1,"
        "\"deviceId\":\"%s\","
        "\"bootId\":\"%s\","
        "\"stream\":\"%s\","
        "\"sequence\":%" PRIu64 ","
        "\"deviceTimeUs\":%" PRIu64 ","
        "\"simulated\":true,"
        "\"payload\":%s"
        "}",
        DEVICE_ID,
        bootId,
        stream,
        sequence,
        timestampUs,
        payload
    );

    if (length < 0 ||
        length >= static_cast<int>(sizeof(buffer)))
    {
        publishErrors++;
        return false;
    }

    // Borrow the stack buffer for synchronous publishing.
    // No dynamic String allocation per message.
    std_msgs__msg__String message = {};

    message.data.data = buffer;
    message.data.size = static_cast<size_t>(length);
    message.data.capacity = sizeof(buffer);

    rcl_ret_t result = rcl_publish(
        publisher,
        &message,
        nullptr
    );

    if (result != RCL_RET_OK)
    {
        publishErrors++;
        return false;
    }

    return true;
}

// ==================================================
// 5. Mock heartbeat: 1 Hz
// ==================================================

void publishHeartbeat(uint64_t nowUs)
{
    char payload[200];

    snprintf(
        payload,
        sizeof(payload),
        "{"
        "\"uptimeMs\":%" PRIu64 ","
        "\"firmwareVersion\":\"%s\","
        "\"freeHeapBytes\":%u,"
        "\"wifiRssiDbm\":%d"
        "}",
        nowUs / 1000ULL,
        FIRMWARE_VERSION,
        static_cast<unsigned>(ESP.getFreeHeap()),
        static_cast<int>(WiFi.RSSI())
    );

    publishTelemetry(
        &heartbeatPublisher,
        "heartbeat",
        heartbeatSequence++,
        nowUs,
        payload
    );
}

// ==================================================
// 6. Mock device status: 20 Hz
// ==================================================

void publishStatus(uint64_t nowUs)
{
    char payload[200];

    snprintf(
        payload,
        sizeof(payload),
        "{"
        "\"targetPositionDeg\":%.3f,"
        "\"actualPositionDeg\":%.3f,"
        "\"temperatureC\":%.3f,"
        "\"voltageV\":%.3f"
        "}",
        0.0,
        static_cast<double>(gaussianNoise(0.05f)),
        30.0 + gaussianNoise(0.02f),
        5.0 + gaussianNoise(0.01f)
    );

    publishTelemetry(
        &statusPublisher,
        "status",
        statusSequence++,
        nowUs,
        payload
    );
}

// ==================================================
// 7. Mock IMU: 200 Hz
// ==================================================

void publishImu(uint64_t nowUs)
{
    float ax = gaussianNoise(0.02f);
    float ay = gaussianNoise(0.02f);
    float az = 9.81f + gaussianNoise(0.02f);

    float gx = gaussianNoise(0.001f);
    float gy = gaussianNoise(0.001f);
    float gz = gaussianNoise(0.001f);

    char payload[240];

    snprintf(
        payload,
        sizeof(payload),
        "{"
        "\"ax\":%.6f,"
        "\"ay\":%.6f,"
        "\"az\":%.6f,"
        "\"gx\":%.6f,"
        "\"gy\":%.6f,"
        "\"gz\":%.6f"
        "}",
        ax, ay, az,
        gx, gy, gz
    );

    publishTelemetry(
        &imuPublisher,
        "imu",
        imuSequence++,
        nowUs,
        payload
    );
}

// ==================================================
// 8. Deadline-based scheduler
// ==================================================

using PublishFunction = void (*)(uint64_t);

void runStream(
    uint64_t& nextUs,
    uint64_t periodUs,
    uint64_t& sequence,
    PublishFunction publish
)
{
    uint64_t nowUs = deviceTimeUs();

    if (nowUs < nextUs)
    {
        return;
    }

    // Skip missed sampling slots instead of sending
    // a burst of stale messages.
    uint64_t missed = (nowUs - nextUs) / periodUs;

    sequence += missed;
    nextUs += (missed + 1) * periodUs;

    publish(nowUs);
}

// ==================================================
// 9. Initialization
// ==================================================

void setup()
{
    Serial.begin(115200);
    delay(1500);

    generateBootId();

    Serial.println();
    Serial.println("RoboTrace ESP32-S3 DUT");
    Serial.printf("Device ID: %s\n", DEVICE_ID);
    Serial.printf("Boot ID: %s\n", bootId);

    Serial.println("Connecting Wi-Fi...");

    set_microros_wifi_transports(
        wifiSsid,
        wifiPassword,
        agentIp,
        AGENT_PORT
    );

    WiFi.setSleep(false);

    Serial.print("ESP32 IP: ");
    Serial.println(WiFi.localIP());

    Serial.print("Agent IP: ");
    Serial.println(agentIp);

    Serial.printf("RSSI: %d dBm\n", WiFi.RSSI());

    Serial.println("Waiting for micro-ROS Agent...");

    while (rmw_uros_ping_agent(1000, 1) != RMW_RET_OK)
    {
        Serial.println("Agent not reachable");
        delay(1000);
    }

    Serial.println("Agent connected");

    allocator = rcl_get_default_allocator();

    checkRcl(
        rclc_support_init(
            &support,
            0,
            nullptr,
            &allocator
        ),
        "support_init"
    );

    checkRcl(
        rclc_node_init_default(
            &node,
            "robotrace_esp32",
            "",
            &support
        ),
        "node_init"
    );

    checkRcl(
        rclc_publisher_init_default(
            &heartbeatPublisher,
            &node,
            ROSIDL_GET_MSG_TYPE_SUPPORT(
                std_msgs, msg, String
            ),
            "/robotrace/heartbeat"
        ),
        "heartbeat_publisher_init"
    );

    checkRcl(
        rclc_publisher_init_best_effort(
            &statusPublisher,
            &node,
            ROSIDL_GET_MSG_TYPE_SUPPORT(
                std_msgs, msg, String
            ),
            "/robotrace/status"
        ),
        "status_publisher_init"
    );

    checkRcl(
        rclc_publisher_init_best_effort(
            &imuPublisher,
            &node,
            ROSIDL_GET_MSG_TYPE_SUPPORT(
                std_msgs, msg, String
            ),
            "/robotrace/imu"
        ),
        "imu_publisher_init"
    );

    // Limit blocking time for reliable heartbeat.
    checkRcl(
        rmw_uros_set_publisher_session_timeout(
            rcl_publisher_get_rmw_handle(&heartbeatPublisher),
            20
        ),
        "heartbeat_session_timeout"
    );

    uint64_t nowUs = deviceTimeUs();

    nextHeartbeatUs = nowUs;
    nextStatusUs = nowUs;
    nextImuUs = nowUs;

    Serial.println("All publishers initialized");
    Serial.println("Telemetry streaming started");
}

// ==================================================
// 10. Main loop
// ==================================================

void loop()
{
    runStream(
        nextImuUs,
        IMU_PERIOD_US,
        imuSequence,
        publishImu
    );

    runStream(
        nextStatusUs,
        STATUS_PERIOD_US,
        statusSequence,
        publishStatus
    );

    runStream(
        nextHeartbeatUs,
        HEARTBEAT_PERIOD_US,
        heartbeatSequence,
        publishHeartbeat
    );

    static uint64_t lastReportUs = 0;

    uint64_t nowUs = deviceTimeUs();

    if (nowUs - lastReportUs >= 5000000ULL)
    {
        lastReportUs = nowUs;

        Serial.printf(
            "HB=%" PRIu64
            " STATUS=%" PRIu64
            " IMU=%" PRIu64
            " ERR=%" PRIu64
            " HEAP=%u RSSI=%d\n",
            heartbeatSequence,
            statusSequence,
            imuSequence,
            publishErrors,
            static_cast<unsigned>(ESP.getFreeHeap()),
            static_cast<int>(WiFi.RSSI())
        );
    }

    // Yield CPU time to FreeRTOS/Wi-Fi tasks.
    delay(1);
}
