#include <Arduino.h>
#include <WiFi.h>
#include <WiFiUdp.h>

#include "config.h"

IPAddress hostIP(
    AGENT_IP_A,
    AGENT_IP_B,
    AGENT_IP_C,
    AGENT_IP_D
);

constexpr uint16_t TEST_PORT = 8889;

WiFiUDP udp;

uint32_t sequence = 0;

void setup()
{
    Serial.begin(115200);
    delay(3000);

    Serial.println();
    Serial.println("========================");
    Serial.println("RoboTrace Hardware Test");
    Serial.println("========================");

    Serial.printf("Chip: %s\n", ESP.getChipModel());
    Serial.printf("CPU: %u MHz\n", ESP.getCpuFreqMHz());
    Serial.printf("Free heap: %u bytes\n", ESP.getFreeHeap());

    WiFi.mode(WIFI_STA);
    WiFi.setSleep(false);

    Serial.printf("Connecting to: %s\n", WIFI_SSID);

    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

    uint32_t start = millis();

    while (WiFi.status() != WL_CONNECTED &&
           millis() - start < 20000)
    {
        Serial.printf(
            "WiFi status: %d\n",
            WiFi.status()
        );

        delay(1000);
    }

    if (WiFi.status() == WL_CONNECTED)
    {
        Serial.println("WiFi connected");

        Serial.print("ESP32 IP: ");
        Serial.println(WiFi.localIP());

        Serial.print("Gateway: ");
        Serial.println(WiFi.gatewayIP());

        Serial.printf("RSSI: %d dBm\n", WiFi.RSSI());

        udp.begin(8890);
    }
    else
    {
        Serial.println("WiFi connection FAILED");
    }
}

void loop()
{
    Serial.printf(
        "Alive | uptime=%lu ms | heap=%u | wifi=%d\n",
        (unsigned long)millis(),
        ESP.getFreeHeap(),
        WiFi.status()
    );

    if (WiFi.status() == WL_CONNECTED)
    {
        char message[128];

        snprintf(
            message,
            sizeof(message),
            "RoboTrace UDP Test sequence=%lu",
            (unsigned long)sequence++
        );

        if (udp.beginPacket(hostIP, TEST_PORT))
        {
            udp.write(
                reinterpret_cast<const uint8_t*>(message),
                strlen(message)
            );

            int result = udp.endPacket();

            Serial.printf(
                "UDP send result=%d | %s\n",
                result,
                message
            );
        }
    }

    delay(1000);
}
