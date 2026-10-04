# Robot catalogue: data quality

Generated from `data/robots.json` (built 2026-10-03T15:56:03+00:00). Every spec is `published` (quoted from a source, with the quote and URL in the file), `derived` (computed from published values; the formula is in the note) or `unavailable` (no reachable source states it; shown as a gap, never guessed).

Totals: derived 28, published 82, unavailable 51.
| Robot | Field | Status | Value | Why |
|---|---|---|---|---|
| Kilobot | `year` | derived | 2012 | First published at ICRA 2012 (Rubenstein, Ahler and Nagpal, 'Kilobot: a low cost scalable robot system for collective behaviors'). |
| Kilobot | `diameter_mm` | derived | 33 mm | The paper equates 10 cm with about 6 robot radii, which implies a diameter of about 3.3 cm. No fetched source states the diameter directly. |
| Kilobot | `mass_g` | unavailable | - | Not stated in the ICRA 2012 paper or on Wikipedia. |
| e-puck (v1.3) | `maker` | derived | EPFL (design), GCtronic (manufacture) | GCtronic hosts the documentation and sells the robot; the design originated at EPFL. |
| e-puck (v1.3) | `year` | unavailable | - | No fetched source states the release year. |
| e-puck (v1.3) | `Bluetooth 2.0 (LMX9838): range_m` | unavailable | - | GCtronic only notes that moving robots several metres apart slows the link; no range is stated. |
| e-puck2 | `maker` | derived | GCtronic | GCtronic documents and sells the e-puck2 (gctronic.com). |
| e-puck2 | `year` | unavailable | - | No fetched source states the release year. |
| e-puck2 | `Wi-Fi (ESP32): range_m` | unavailable | - | Wi-Fi range depends on the environment and is not published for the e-puck2. |
| e-puck2 | `Bluetooth LE (ESP32): nominal_bitrate_kbps` | derived | 1000 kbit/s | Standard Bluetooth LE PHY rate. Converted from 1 Mbit/s. |
| e-puck2 | `Bluetooth LE (ESP32): range_m` | unavailable | - | Not published for the e-puck2. |
| Thymio II (Wireless) | `onboard_compute` | unavailable | - | The product page does not name the microcontroller. |
| Thymio II (Wireless) | `year` | unavailable | - | No fetched source states the release year. |
| Thymio II (Wireless) | `diameter_mm` | derived | 112 mm | Largest footprint dimension of an 11 x 11.2 cm body. Converted from 11.2 cm. |
| Thymio II (Wireless) | `802.15.4 radio module: nominal_bitrate_kbps` | derived | 250 kbit/s | Mobsya names the 802.15.4 protocol at 2.4 GHz (quote: 'funkmodul-protokoll : 2,4 ghz, 802.15.4 protokoll'); 250 kbit/s is that band's standard rate. |
| Thymio II (Wireless) | `802.15.4 radio module: range_m` | derived | 10 m | The standard's nominal range; Mobsya does not publish one. |
| Khepera IV | `maker` | derived | K-Team | Swiss manufacturer of the Khepera series. |
| Khepera IV | `max_speed_m_s` | unavailable | - | Only K-Team's spec page states it, and that page could not be fetched with a valid certificate. |
| Khepera IV | `Wi-Fi (Gumstix module): nominal_bitrate_kbps` | unavailable | - | The sources reached say the module supports Wi-Fi and Bluetooth but not which 802.11 version. |
| Khepera IV | `Wi-Fi (Gumstix module): range_m` | unavailable | - | Not published in the sources reached. |
| Crazyflie 2.1 | `year` | unavailable | - | The product page does not state a release year. |
| Crazyflie 2.1 | `diameter_mm` | derived | 92 mm | Motor-to-motor width used as the diameter. |
| Crazyflie 2.1 | `max_speed_m_s` | unavailable | - | Bitcraze does not publish a top speed. |
| Crazyflie 2.1 | `Bluetooth LE (nRF51822): nominal_bitrate_kbps` | derived | 1000 kbit/s | Standard Bluetooth LE PHY rate. Converted from 1 Mbit/s. |
| Crazyflie 2.1 | `Bluetooth LE (nRF51822): range_m` | unavailable | - | Not published for Bluetooth LE. |
| TurtleBot3 Burger | `year` | unavailable | - | The e-manual does not state a release year. |
| TurtleBot3 Burger | `diameter_mm` | derived | 178 mm | Largest footprint dimension (width). |
| TurtleBot3 Burger | `Wi-Fi (Raspberry Pi 4): nominal_bitrate_kbps` | derived | 433000 kbit/s | Single-antenna 802.11ac at 80 MHz, the Raspberry Pi 4's Wi-Fi class. ROBOTIS does not publish a link rate. Converted from 433 Mbit/s. |
| TurtleBot3 Burger | `Wi-Fi (Raspberry Pi 4): range_m` | unavailable | - | Not published. |
| TurtleBot3 Waffle Pi | `year` | unavailable | - | The e-manual does not state a release year. |
| TurtleBot3 Waffle Pi | `diameter_mm` | derived | 306 mm | Largest footprint dimension (width). |
| TurtleBot3 Waffle Pi | `Wi-Fi (Raspberry Pi 4): nominal_bitrate_kbps` | derived | 433000 kbit/s | Single-antenna 802.11ac at 80 MHz, the Raspberry Pi 4's Wi-Fi class. ROBOTIS does not publish a link rate. Converted from 433 Mbit/s. |
| TurtleBot3 Waffle Pi | `Wi-Fi (Raspberry Pi 4): range_m` | unavailable | - | Not published. |
| Jackal UGV | `onboard_compute` | unavailable | - | Clearpath lists an onboard computer but not its model. |
| Jackal UGV | `year` | unavailable | - | The product page does not state a release year. |
| Jackal UGV | `diameter_mm` | derived | 508 mm | Largest footprint dimension (length). |
| Jackal UGV | `Wi-Fi: nominal_bitrate_kbps` | unavailable | - | Clearpath mentions Wi-Fi and Bluetooth but not the radio or standard. |
| Jackal UGV | `Wi-Fi: range_m` | unavailable | - | Not published. |
| mROBerTO | `maker` | derived | University of Toronto (CIM Lab) | Developed and documented by the lab whose page is the source. |
| mROBerTO | `diameter_mm` | derived | 16 mm | Side of a 16 x 16 mm square footprint. |
| mROBerTO | `mass_g` | unavailable | - | Not stated in the sources reached. |
| mROBerTO | `max_speed_m_s` | unavailable | - | Not stated in the sources reached. |
| mROBerTO | `battery_min` | unavailable | - | Not stated in the sources reached. |
| mROBerTO | `Bluetooth LE / ANT (nRF51422): nominal_bitrate_kbps` | derived | 1000 kbit/s | Standard Bluetooth LE PHY rate of the nRF51422's radio. Converted from 1 Mbit/s. |
| mROBerTO | `Bluetooth LE / ANT (nRF51422): range_m` | unavailable | - | Not stated in the sources reached. |
| mROBerTO | `Infrared ranging: nominal_bitrate_kbps` | unavailable | - | Not stated in the sources reached. |
| Pheeno | `year` | derived | 2016 | Introduced in the ICRA 2016 paper 'Pheeno, a versatile swarm robotic research and education platform'. |
| Pheeno | `mass_g` | unavailable | - | Not stated in the paper. |
| Pheeno | `Wi-Fi (USB adapter): nominal_bitrate_kbps` | unavailable | - | Depends on the USB Wi-Fi adapter fitted, which the paper does not specify. |
| Pheeno | `Wi-Fi (USB adapter): range_m` | unavailable | - | Not stated. |
| Zooids | `maker` | derived | Inria and Stanford University | Authors' institutions on the UIST 2016 paper. |
| Zooids | `nRF24L01+: nominal_bitrate_kbps` | derived | 2000 kbit/s | Fastest air rate of the nRF24L01+ named in the paper; the paper does not say which rate it uses. Converted from 2 Mbit/s. |
| Zooids | `nRF24L01+: range_m` | unavailable | - | Tabletop use; no range stated. |
| Elisa-3 | `maker` | derived | GCtronic | GCtronic documents and sells the Elisa-3 (gctronic.com). |
| Elisa-3 | `year` | unavailable | - | No fetched source states the release year. |
| Elisa-3 | `nRF24L01+: nominal_bitrate_kbps` | derived | 2000 kbit/s | Fastest air rate of the nRF24L01+ named on the Elisa-3 page. GCtronic adds that throughput depends on the number of robots (e.g. 250 Hz for 4 robots, 10 Hz for 100). Converted from 2 Mbit/s. |
| Elisa-3 | `Infrared local communication: nominal_bitrate_kbps` | unavailable | - | Not stated. |
| Elisa-3 | `Infrared local communication: range_m` | unavailable | - | Not stated. |
| AlphaBot2-Pi | `year` | unavailable | - | Not stated on the product page. |
| AlphaBot2-Pi | `diameter_mm` | unavailable | - | The product page shows a dimension drawing as an image; no dimensions are given in text. |
| AlphaBot2-Pi | `max_speed_m_s` | unavailable | - | Not stated; Waveshare gives only motor RPM. |
| AlphaBot2-Pi | `battery_min` | unavailable | - | Runs on user-supplied cells; no run time stated. |
| AlphaBot2-Pi | `Wi-Fi (Raspberry Pi 3): nominal_bitrate_kbps` | derived | 72000 kbit/s | Waveshare lists '802.11n wifi nic' for the Raspberry Pi 3; 72 Mbit/s is 802.11n's single-stream 20 MHz rate. Converted from 72 Mbit/s. |
| AlphaBot2-Pi | `Wi-Fi (Raspberry Pi 3): range_m` | unavailable | - | Not published. |
| AlphaBot2-Pi | `Bluetooth 4.1 (Raspberry Pi 3): nominal_bitrate_kbps` | derived | 1000 kbit/s | Bluetooth LE PHY rate. Converted from 1 Mbit/s. |
| AlphaBot2-Pi | `Bluetooth 4.1 (Raspberry Pi 3): range_m` | unavailable | - | Not published. |
| Duckiebot DB21M | `diameter_mm` | unavailable | - | Not stated in the operations manual. |
| Duckiebot DB21M | `mass_g` | unavailable | - | Not stated in the operations manual. |
| Duckiebot DB21M | `max_speed_m_s` | unavailable | - | Not stated in the operations manual. |
| Duckiebot DB21M | `battery_min` | unavailable | - | Not stated in the operations manual. |
| Duckiebot DB21M | `Wi-Fi (USB dongle): nominal_bitrate_kbps` | unavailable | - | The Wi-Fi dongle's model and standard are not stated in the manual. |
| Duckiebot DB21M | `Wi-Fi (USB dongle): range_m` | unavailable | - | Not stated. |
| RoboMaster EP | `onboard_compute` | unavailable | - | The specs page does not name the processor. |
| RoboMaster EP | `year` | unavailable | - | Not stated on the specs page. |
| RoboMaster EP | `diameter_mm` | derived | 320 mm | Largest footprint dimension (length). |
| RoboMaster EP | `Wi-Fi: nominal_bitrate_kbps` | derived | 72000 kbit/s | DJI lists 'transmission standard ieee802.11a/b/g/n'; 72 Mbit/s is 802.11n's single-stream 20 MHz rate. DJI's own 'max live view bitrate 6 mbps' is a video setting, not the link ceiling. Converted from 72 Mbit/s. |
| Pololu 3pi+ 32U4 (Standard) | `year` | unavailable | - | Not stated on the product page. |
| Pololu 3pi+ 32U4 (Standard) | `mass_g` | unavailable | - | Not stated on the product page. |
| Pololu 3pi+ 32U4 (Standard) | `battery_min` | unavailable | - | Runs on user-supplied AAA cells; no run time stated. |
