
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

// ============================================================
// Configuration
// ============================================================

constexpr float GRAVITY = 9.81f;
constexpr float PI_F = 3.14159265358979323846f;

constexpr uint64_t HEARTBEAT_PERIOD_US =
    1000000ULL / HEARTBEAT_HZ;

constexpr uint64_t STATUS_PERIOD_US =
    1000000ULL / STATUS_HZ;

constexpr uint64_t IMU_PERIOD_US =
    1000000ULL / IMU_HZ;

char wifiSsid[] = WIFI_SSID;
char wifiPassword[] = WIFI_PASSWORD;

IPAddress agentIp(
    AGENT_IP_A,
    AGENT_IP_B,
    AGENT_IP_C,
    AGENT_IP_D
);

// ============================================================
// micro-ROS Entities
// ============================================================

rcl_allocator_t allocator;
rclc_support_t support;
rcl_node_t node;

rcl_publisher_t heartbeatPublisher;
rcl_publisher_t statusPublisher;
rcl_publisher_t imuPublisher;

// ============================================================
// Device State
// ============================================================

char bootId[40];

uint64_t heartbeatSequence = 0;
uint64_t statusSequence = 0;
uint64_t imuSequence = 0;

uint64_t nextHeartbeatUs = 0;
uint64_t nextStatusUs = 0;
uint64_t nextImuUs = 0;

uint64_t publishErrors = 0;
uint64_t injectedDrops = 0;
uint64_t schedulerMissedSlots = 0;

uint64_t lastReportUs = 0;

// ============================================================
// Mock Scenario State
// ============================================================

enum class MockScenario {
    NORMAL,
    TILT,
    VIBRATION,
    IMPACT,
    DROPOUT
};

MockScenario currentScenario =
    MockScenario::NORMAL;

uint64_t scenarioStartUs = 0;
uint64_t scenarioSampleCount = 0;

struct MockImu {
    float ax;
    float ay;
    float az;

    float gx;
    float gy;
    float gz;
};

// ============================================================
// Utility Functions
// ============================================================

uint64_t deviceTimeUs() {
    return static_cast<uint64_t>(
        esp_timer_get_time()
    );
}

void generateBootId() {
    snprintf(
        bootId,
        sizeof(bootId),
        "%08" PRIx32 "-%08" PRIx32
        "-%08" PRIx32 "-%08" PRIx32,
        esp_random(),
        esp_random(),
        esp_random(),
        esp_random()
    );
}

void checkRcl(
    rcl_ret_t result,
    const char* operation
) {
    if (result == RCL_RET_OK) {
        return;
    }

    Serial.printf(
        "micro-ROS error: %s, code=%d\n",
        operation,
        static_cast<int>(result)
    );

    delay(3000);

    ESP.restart();
}

// ============================================================
// Gaussian Noise
// Box-Muller Transform
// ============================================================

float gaussianNoise(float sigma) {
    const double u1 =
        (static_cast<double>(esp_random()) + 1.0)
        / 4294967297.0;

    const double u2 =
        static_cast<double>(esp_random())
        / 4294967296.0;

    return sigma * static_cast<float>(
        sqrt(-2.0 * log(u1)) *
        cos(2.0 * PI_F * u2)
    );
}

// ============================================================
// Scenario Management
// ============================================================

const char* scenarioName() {
    switch (currentScenario) {
        case MockScenario::NORMAL:
            return "NORMAL";

        case MockScenario::TILT:
            return "TILT";

        case MockScenario::VIBRATION:
            return "VIBRATION";

        case MockScenario::IMPACT:
            return "IMPACT";

        case MockScenario::DROPOUT:
            return "DROPOUT";

        default:
            return "UNKNOWN";
    }
}

void printScenarioHelp() {
    Serial.println();
    Serial.println("==========================");
    Serial.println("RoboTrace Fault Injection");
    Serial.println("==========================");

    Serial.println("0 : Normal");
    Serial.println("1 : Tilt 30 degrees");
    Serial.println("2 : Vibration 25 Hz");
    Serial.println("3 : Impact");
    Serial.println("4 : Dropout 10 percent");
    Serial.println("h : Help");

    Serial.printf(
        "Current scenario: %s\n",
        scenarioName()
    );

    Serial.println("==========================");
}

void setScenario(MockScenario scenario) {
    currentScenario = scenario;

    scenarioStartUs = deviceTimeUs();
    scenarioSampleCount = 0;

    Serial.printf(
        "Scenario changed: %s\n",
        scenarioName()
    );
}

void handleScenarioCommand() {
    while (Serial.available() > 0) {
        const char command = Serial.read();

        switch (command) {
            case '0':
                setScenario(MockScenario::NORMAL);
                break;

            case '1':
                setScenario(MockScenario::TILT);
                break;

            case '2':
                setScenario(MockScenario::VIBRATION);
                break;

            case '3':
                setScenario(MockScenario::IMPACT);
                break;

            case '4':
                setScenario(MockScenario::DROPOUT);
                break;

            case 'h':
            case 'H':
            case '?':
                printScenarioHelp();
                break;

            default:
                // Ignore newline and other characters.
                break;
        }
    }
}

// ============================================================
// Mock IMU Signal Generator
// ============================================================

MockImu generateMockImu(uint64_t nowUs) {
    const double t =
        static_cast<double>(
            nowUs - scenarioStartUs
        ) / 1000000.0;

    MockImu imu = {
        gaussianNoise(0.02f),
        gaussianNoise(0.02f),
        GRAVITY + gaussianNoise(0.02f),

        gaussianNoise(0.001f),
        gaussianNoise(0.001f),
        gaussianNoise(0.001f)
    };

    switch (currentScenario) {

        // ----------------------------------------------------
        // Normal stationary IMU
        // ----------------------------------------------------

        case MockScenario::NORMAL:
            break;

        // ----------------------------------------------------
        // Static inclination: 30 degrees
        // ----------------------------------------------------

        case MockScenario::TILT: {
            constexpr float angle =
                30.0f * PI_F / 180.0f;

            imu.ax += GRAVITY * sinf(angle);

            imu.az +=
                GRAVITY * cosf(angle) - GRAVITY;

            break;
        }

        // ----------------------------------------------------
        // Periodic vibration: 25 Hz
        // ----------------------------------------------------

        case MockScenario::VIBRATION: {
            const float wave = static_cast<float>(
                sin(2.0 * PI_F * 25.0 * t)
            );

            imu.ax += 1.5f * wave;
            imu.az += 0.5f * wave;

            break;
        }

        // ----------------------------------------------------
        // Synthetic impact every 3 seconds
        // ----------------------------------------------------

        case MockScenario::IMPACT: {
            const double phase = fmod(t, 3.0);

            const double x =
                (phase - 1.0) / 0.025;

            imu.az += static_cast<float>(
                25.0 * exp(-x * x)
            );

            break;
        }

        // ----------------------------------------------------
        // Dropout handled by publishImu()
        // ----------------------------------------------------

        case MockScenario::DROPOUT:
            break;
    }

    return imu;
}

// ============================================================
// Generic Telemetry Publisher
// ============================================================

bool publishTelemetry(
    rcl_publisher_t* publisher,
    const char* stream,
    uint64_t sequence,
    uint64_t timestampUs,
    const char* payload
) {
    char buffer[640];

    const int length = snprintf(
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

    if (
        length < 0 ||
        length >= static_cast<int>(sizeof(buffer))
    ) {
        publishErrors++;
        return false;
    }

    std_msgs__msg__String message = {};

    message.data.data = buffer;
    message.data.size = static_cast<size_t>(length);
    message.data.capacity = sizeof(buffer);

    const rcl_ret_t result = rcl_publish(
        publisher,
        &message,
        nullptr
    );

    if (result != RCL_RET_OK) {
        publishErrors++;
        return false;
    }

    return true;
}

// ============================================================
// Heartbeat Publisher — 1 Hz
// Real device metadata
// ============================================================

void publishHeartbeat(uint64_t nowUs) {
    char payload[256];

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
        static_cast<unsigned int>(
            ESP.getFreeHeap()
        ),
        static_cast<int>(WiFi.RSSI())
    );

    publishTelemetry(
        &heartbeatPublisher,
        "heartbeat",
        heartbeatSequence,
        nowUs,
        payload
    );

    heartbeatSequence++;
}

// ============================================================
// Status Publisher — 20 Hz
// Simulated actuator and environmental data
// ============================================================

void publishStatus(uint64_t nowUs) {
    char payload[256];

    const float targetPosition = 0.0f;

    const float actualPosition =
        gaussianNoise(0.05f);

    const float temperature =
        30.0f + gaussianNoise(0.02f);

    const float voltage =
        5.0f + gaussianNoise(0.01f);

    snprintf(
        payload,
        sizeof(payload),

        "{"
        "\"targetPositionDeg\":%.3f,"
        "\"actualPositionDeg\":%.3f,"
        "\"temperatureC\":%.3f,"
        "\"voltageV\":%.3f"
        "}",

        targetPosition,
        actualPosition,
        temperature,
        voltage
    );

    publishTelemetry(
        &statusPublisher,
        "status",
        statusSequence,
        nowUs,
        payload
    );

    statusSequence++;
}

// ============================================================
// IMU Publisher — 200 Hz
// ============================================================

void publishImu(uint64_t nowUs) {
    scenarioSampleCount++;

    // Intentionally skip every tenth scheduled
    // publication during the dropout scenario.
    //
    // Sequence still increases so the collector
    // can detect the missing sample.

    if (
        currentScenario == MockScenario::DROPOUT &&
        scenarioSampleCount % 10 == 0
    ) {
        injectedDrops++;
        imuSequence++;
        return;
    }

    const MockImu imu = generateMockImu(nowUs);

    char payload[256];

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

        imu.ax,
        imu.ay,
        imu.az,

        imu.gx,
        imu.gy,
        imu.gz
    );

    publishTelemetry(
        &imuPublisher,
        "imu",
        imuSequence,
        nowUs,
        payload
    );

    imuSequence++;
}

// ============================================================
// Deadline-based Stream Scheduler
// ============================================================

using PublishFunction = void (*)(uint64_t);

void runStream(
    uint64_t& nextUs,
    uint64_t periodUs,
    uint64_t& sequence,
    PublishFunction publish
) {
    const uint64_t nowUs = deviceTimeUs();

    if (nowUs < nextUs) {
        return;
    }

    const uint64_t missed =
        (nowUs - nextUs) / periodUs;

    if (missed > 0) {
        sequence += missed;
        schedulerMissedSlots += missed;
    }

    nextUs += (missed + 1) * periodUs;

    publish(nowUs);
}

// ============================================================
// micro-ROS Initialization
// ============================================================

void initializeMicroRos() {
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

    // Heartbeat: Reliable

    checkRcl(
        rclc_publisher_init_default(
            &heartbeatPublisher,
            &node,
            ROSIDL_GET_MSG_TYPE_SUPPORT(
                std_msgs,
                msg,
                String
            ),
            "/robotrace/heartbeat"
        ),
        "heartbeat_publisher"
    );

    // Status: Best Effort

    checkRcl(
        rclc_publisher_init_best_effort(
            &statusPublisher,
            &node,
            ROSIDL_GET_MSG_TYPE_SUPPORT(
                std_msgs,
                msg,
                String
            ),
            "/robotrace/status"
        ),
        "status_publisher"
    );

    // IMU: Best Effort

    checkRcl(
        rclc_publisher_init_best_effort(
            &imuPublisher,
            &node,
            ROSIDL_GET_MSG_TYPE_SUPPORT(
                std_msgs,
                msg,
                String
            ),
            "/robotrace/imu"
        ),
        "imu_publisher"
    );

    // Limit blocking time for reliable heartbeat.
    // Use the RMW publisher handle.

    checkRcl(
        rmw_uros_set_publisher_session_timeout(
            rcl_publisher_get_rmw_handle(
                &heartbeatPublisher
            ),
            20
        ),
        "heartbeat_session_timeout"
    );

    Serial.println(
        "All publishers initialized"
    );
}

// ============================================================
// Setup
// ============================================================

void setup() {
    Serial.begin(115200);

    delay(1500);

    generateBootId();

    Serial.println();
    Serial.println("==========================");
    Serial.println("RoboTrace AI ESP32-S3");
    Serial.println("Day 5 Fault Injection");
    Serial.println("==========================");

    Serial.printf(
        "Device: %s\n",
        DEVICE_ID
    );

    Serial.printf(
        "Boot ID: %s\n",
        bootId
    );

    Serial.printf(
        "Firmware: %s\n",
        FIRMWARE_VERSION
    );

    Serial.printf(
        "Connecting to WiFi: %s\n",
        wifiSsid
    );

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

    Serial.printf(
        "RSSI: %d dBm\n",
        WiFi.RSSI()
    );

    Serial.println(
        "Waiting for micro-ROS Agent..."
    );

    while (
        rmw_uros_ping_agent(1000, 1)
        != RMW_RET_OK
    ) {
        Serial.println(
            "Agent unavailable, retrying..."
        );

        delay(1000);
    }

    Serial.println("Agent connected");

    initializeMicroRos();

    const uint64_t nowUs = deviceTimeUs();

    nextHeartbeatUs = nowUs;
    nextStatusUs = nowUs;
    nextImuUs = nowUs;

    scenarioStartUs = nowUs;
    lastReportUs = nowUs;

    Serial.println(
        "Telemetry streaming started"
    );

    printScenarioHelp();
}

// ============================================================
// Runtime Loop
// ============================================================

void loop() {
    // USB Serial fault injection commands.

    handleScenarioCommand();

    // High-frequency stream first.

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

    // Runtime diagnostics every 5 seconds.

    const uint64_t nowUs = deviceTimeUs();

    if (
        nowUs - lastReportUs >= 5000000ULL
    ) {
        lastReportUs = nowUs;

        Serial.printf(
            "MODE=%s "
            "HB=%" PRIu64 " "
            "STATUS=%" PRIu64 " "
            "IMU=%" PRIu64 " "
            "ERR=%" PRIu64 " "
            "DROPS=%" PRIu64 " "
            "MISSED=%" PRIu64 " "
            "HEAP=%u "
            "RSSI=%d\n",

            scenarioName(),

            heartbeatSequence,
            statusSequence,
            imuSequence,

            publishErrors,
            injectedDrops,
            schedulerMissedSlots,

            static_cast<unsigned int>(
                ESP.getFreeHeap()
            ),

            static_cast<int>(
                WiFi.RSSI()
            )
        );
    }

    delay(1);
}
