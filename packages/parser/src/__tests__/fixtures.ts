/**
 * OCR-shaped test fixtures. These mimic Tesseract output on the real
 * screenshots — line order and spacing as OCR returns them, with the
 * layout quirks (interleaved two-column roster, ETD badges, layover
 * hotel rows) intact.
 *
 * Sources:
 * - Trip 30030 app view: ~/workspace/user/files/298EA288-...-photo-48C20E5C-....jpg
 * - Trip 30030 roster: ~/workspace/user/files/6445E144-...-photo-3EDAC479-....jpg
 * - Trip 011397 app view: ~/workspace/user/files/B9D6F21F-...-photo-91509A0B-....jpg
 * - Trip 011397 roster: ~/workspace/user/files/1EDA556E-...-photo-02EE3E83-....jpg
 * - Trip 40033 app view: ~/workspace/user/files/45055AB3-...-photo-B22FF87F-....jpg
 * - October paystub: ~/workspace/research_notes/paystub-format-dec2026/paystub-sample.jpg
 */

export const TRIP_30030_FORMAT1 = `Nov 02 05:45 - Nov 03 23:02 (2d)
Trip
30030
Pos Stn Layovers
FD ANC GEG
25:33h
CR/TFP 12.5 FAR block time 7:50h
Details Offer Details
Nov 02 06:35 - Nov 02 11:20
AS 75
ANC - SEA
Pos AC Block
FD 8CN 3:45h
Nov 02 13:08 - Nov 02 14:06
AS 355
SEA - GEG
Pos AC Block
FD 9CE 0:58h
Nov 02 14:21 - Nov 03 15:54
GEG - The Davenport Tower
25:33h
Nov 03 16:40 - Nov 03 17:55
AS 423
GEG - SEA
Pos AC Pnr
DH 39M AWAPMC
Nov 03 20:23 - Nov 03 22:47
ETD: +0:25
AS 408
SEA - ANC
Pos AC Block
FD 39M 3:24h`;

export const TRIP_30030_FORMAT2 = `Roster Trip Information
Trip Id: 30030
Operates: Only on Mon 02Nov2026
Day Flight Departure-Arrival Start End Block A/C Cnx PNR CR/TFP
Duty start 05:45
02Nov 075 ANC-SEA 06:35 11:20 03:45 8CN* 01:48 4.0 / 4.0
02Nov 355 SEA-GEG 13:08 14:06 00:58 9CE 1.0 / 1.0
Duty end 14:21
The Davenport Tower (509) 789-6965
Spokane Limousine (509) 747-9235
Duty start 15:54
03Nov DH 423 GEG-SEA 16:40 17:55 - 39M* 02:28 AWAPMC 1.0 / 1.0
03Nov 408 SEA-ANC 20:23 22:47 03:24 39M 4.0 / 4.0
Duty end 23:02
Duty Summary Trip Summary
Duty: 07:36 Pos: FD
Block: 04:43 Homebase: ANC
Rest: 25:33 Duty Time: 15:44
Subtotal CR/TFP: 5.0 / 5.0 Block Time: 08:07
Sit Pay: 0.0 / 0.0 Subtotal CR/TFP: 10.0 / 10.0
Boarding Pay: 0.0 / 1.0 Sit Pay: 1.0 / 1.0
Total CR/TFP: 5.0 / 6.0 Boarding Pay: 0.0 / 1.5
Duty: 08:08 Total CR/TFP: 11.0 / 12.5
Block: 03:24 Trip Days: 2
Rest: - TAFB: 41:17
Subtotal CR/TFP: 5.0 / 5.0 Training Tag: -
Sit Pay: 1.0 / 1.0
Boarding Pay: 0.0 / 0.5
Total CR/TFP: 6.0 / 6.5`;

export const TRIP_011397_FORMAT1 = `Nov 23 10:07 - Nov 24 16:31 (2d)
Trip
011397
Pos Stn Layovers
FC ANC JNU
17:29h
2
CR/TFP 12.1 FAR block time 2:55h
Details
Nov 23 11:07 - Nov 23 12:48
FDHNN ANC - JNU
0d 1:41h
Nov 23 13:03 - Nov 24 06:32
JNU - FOUR POINTS SHERATON
17:29h
Nov 24 07:27 - Nov 24 08:31
ETD: +0:10
AS 60
JNU - KTN
Pos AC Block
FC 39M 1:04h
Nov 24 09:36 - Nov 24 12:45
ETD: +0:16
AS 60
KTN - SEA
Pos AC Block
FC 39M 2:09h
Nov 24 13:55 - Nov 24 16:16
FDHNN SEA - ANC
0d 3:21h`;

export const TRIP_011397_FORMAT2 = `Roster Trip Information
Trip Id: 011397
Operates: Only on Mon 23Nov2026
Day Flight Departure-Arrival Start End Block A/C Cnx PNR CR/TFP
Duty start 10:07
23Nov FDHNN ANC-JNU 11:07 12:48 - - 1.8 / 1.8
Duty end 13:03
FOUR POINTS SHERATON (907) 586-6900
Juneau Taxi & Tours (907) 723-9797
Duty start 06:32
24Nov 060 JNU-KTN 07:27 08:31 01:04 39M 01:05 1.0 / 1.0
24Nov 060 KTN-SEA 09:36 12:45 02:09 39M 01:10 2.1 / 2.1
24Nov FDHNN SEA-ANC 13:55 16:16 - - 4.0 / 4.0
Duty end 16:31
Duty Summary Trip Summary
Duty: 02:56 Pos: FC
Block: 00:00 Homebase: ANC
Rest: 17:29 Duty Time: 12:55
Subtotal CR/TFP: 4.0 / 4.0 Block Time: 03:13
Sit Pay: 0.0 / 0.0 Subtotal CR/TFP: 11.1 / 11.1
Boarding Pay: 0.0 / 0.0 Sit Pay: 0.0 / 0.0
Total CR/TFP: 4.0 / 4.0 Boarding Pay: 0.0 / 1.0
Duty: 09:59 Total CR/TFP: 11.1 / 12.1
Block: 03:13 Trip Days: 2
Rest: - TAFB: 30:24
Subtotal CR/TFP: 7.1 / 7.1 Training Tag: -
Sit Pay: 0.0 / 0.0
Boarding Pay: 0.0 / 1.0
Total CR/TFP: 7.1 / 8.1
Crews on trip
Jane Doe 123456
John Smith 789012`;

export const TRIP_40033_FORMAT1 = `Dec 16 04:46 - Dec 17 06:46 (2d)
Trip
40033
Pos Stn Layovers
FB ANC FAI
14:11h
CR/TFP 12.5 FAR block time 5:03h
Details Trade Offers
Advertise Remark early report, 2nd day.
Dec 16 05:46 - Dec 16 07:39
AS 55
ANC - SCC
Pos AC Block
FB 73W 1:53h
Dec 16 08:23 - Dec 16 10:12
AS 55
SCC - ANC
Pos AC Block
FB 73W 1:49h
Dec 16 12:55 - Dec 16 13:59
QX 2302
ANC - FAI
Pos AC
DH E75
Dec 16 14:14 - Dec 17 04:25
FAI - Westmark Fairbanks Hotel
14:11h
Dec 17 05:10 - Dec 17 06:31
AS 216
FAI - ANC
Pos AC Block
FB 73W 1:21h`;

/** Same as TRIP_30030_FORMAT1 but with an OCR misread in the headline number. */
export const TRIP_30030_FORMAT1_OCR_NOISE = TRIP_30030_FORMAT1.replace(
  'CR/TFP 12.5',
  'CR/TFP l2.5',
);

/**
 * October paystub (pay = September trips), OCR-shaped. The 14 Current
 * lines: 13 with nonzero Current earnings plus the $0 FA - DAY Per Diem
 * line (the per-diem pair the reconciler needs). Gross $6,733.20,
 * net $3,841.68. Taxes/deductions sections are present to prove the
 * parser ignores them.
 */
export const OCTOBER_PAYSTUB = `HOURS AND EARNINGS / ($) = PBP Eligible Earnings
Description Rate Current Hours Current Earnings YTD Hours YTD Earnings
Airport Parking 75.00 150.00
FA - Block Delay ($) 43.780000 0.30 13.13 7.20 291.98
FA - Boarding Pay ($) 43.780000 2.00 87.56 49.50 2,044.13
FA - First FA Pay ($) 4.000000 17.60 70.40 103.60 414.40
FA - Delay Pay ($) 43.780000 0.80 35.02 12.50 513.62
FA - RON PerDiem (non-taxable) 2.800000 95.77 268.16 1,158.33 3,228.99
Off - State Sick (Flight) ($) 43.780000 15.20 665.46 29.80 1,232.90
Duty Period Minimum ($) 43.780000 3.90 170.74 30.70 1,243.90
Off - Vacation (Flight) ($) 43.780000 28.00 1,225.84 28.00 1,225.84
Sit Pay ($) 43.780000 1.00 43.78 8.00 339.68
FA - 1.5 Trip Pay ($) 65.670000 2.10 137.91 55.70 3,397.16
FA - 1.0 Trip Pay ($) 43.780000 6.00 262.68 227.90 9,524.05
FA - 2.0 Trip Pay ($) 87.560000 42.00 3,677.52 158.60 13,103.24
FA - DAY Per Diem (taxable) 0.00 0.00 86.50 238.93
TOTAL: 214.67 6,733.20 2,257.93 50,147.55
TAXES
Description Current YTD
Fed Withholding 852.46 5,951.07
Fed MED/EE 90.60 672.54
TOTAL: 1,357.65 9,827.21
TOTAL GROSS FED TAXABLE GROSS TOTAL TAXES TOTAL DEDUCTIONS NET PAY
Current 6,733.20 5,513.18 1,357.65 1,533.87 3,841.68
YTD 50,147.55 41,465.84 9,827.21 11,425.50 28,894.84`;

/** Negative MPR adjustment line (YTD -$385.00) — parses, never errors. */
export const PAYSTUB_NEGATIVE_MPR = `HOURS AND EARNINGS / ($) = PBP Eligible Earnings
Description Rate Current Hours Current Earnings YTD Hours YTD Earnings
2.0 times Min Pay Rules ($) 0.00 0.00 -5.00 -385.00
1.5 times Min Pay Rules ($) 0.00 0.00 4.00 262.68
TOTAL: 0.00 0.00 -1.00 -122.32
TOTAL GROSS FED TAXABLE GROSS TOTAL TAXES TOTAL DEDUCTIONS NET PAY
Current 0.00 0.00 0.00 0.00 0.00`;

// Trip 002334 roster — Sera's Dec 10, 2026 test case (friend's trip, step 11).
// Decimal-drop OCR throughout: Sit Pay 2.0 reads '20', leg credit 1.8 reads
// '18', total 38.1 reads '381'. Ground truth from Rainmaker the same day:
// Dec 6 duty 19:17, JNU-ANC 1.8 TFP at 3.0x (Trp30 1.80), GdDly 09:06.
// Dec 7 is a full free day, so the 4.0 gap between leg credits (27.1) and
// the 31.1 subtotal is EOR (§21.D.2).
export const TRIP_002334_FORMAT2 = `Roster Trip Information Alaska
Date: 06Dec2026 AIRLINES
Trip Id: 002334
Operates: Only on Sun 06Dec2026 Duty Summary Trip Summary
Day Flight Departure-Arrival Start End Block A/C Cnx PNR CR/TFP
Duty start 06:00 Duty: 19:17 Pos: FA
06Dec 065 SEA-KTN 06:52 07:51 01:59 73W 01:00 21/21A Block: 05:32 Homebase: SEA
06Dec 065 KTN-WRG 08:51 09:45 00:54 73W 00:32 1.0/1.0A Rest: 24:39 Duty Time: 47:13
06Dec 065 WRG-PSG 10:17 10:37 00:20 73W 01:02 1.0/1.0A Subtotal CR/TFP: 6.9/6.9A Block Time: 24:50
06Dec 065 PSG-JNU 11:39 12:17 00:38 73W 10:04 1.0/1.0A Sit Pay: 1.0/1.0 Subtotal CR/TFP: 31.1/31.1A
06Dec 065 JNU-ANC 22:21 00:02 01:41 73W 18/18A Boarding Pay: 0.0/2.5 Sit Pay: 20/20
Duty end 00:17 Total CR/TFP: 7.9/10.4 Boarding Pay: 0.0/5.0
Total CR/TFP: 33.1/381
Hotel Captain Cook (907) 276-6000 Trip Days: 5
BAC Limousine and Bus Service (907) 222-2600 TAFB: 103:15
Training Tag:
Duty start 00:56 Duty: 09:26
08Dec 098 ANC-SEA 01:40 06:09 03:29 73W* 02:45 4.0/4.0A Block: 05:42
08Dec 283 SEA-SC 08:54 11:07 02:13 8CE 21/21A Rest: 19:13
Duty end 11:22 Subtotal CR/TFP: 6.1/6.1A
Sit Pay: 0.0/0.0
Marriott San Jose (408) 280-1300 Boarding Pay: 0.0/1.0
Allied Crew Transport S)C 888-603-0141 Total CR/TFP: 6.1/71
Duty start 06:35 Duty: 10:30
09Dec 691 SJC-LAX 07:21 08:48 01:27 9CN* 02:02 1.2/1.2A Block: 07:27
09Dec 290 LAX-EWR 10:50 19:50 06:00 8CN 6.5/6.5A Rest: 12:10
Duty end 20:05 Subtotal CR/TFP: 7.7/77A
Sit Pay: 1.0/1.0
Hilton Newark Airport EWR (908) 351-3900 Boarding Pay: 0.0/1.0
JE Limo LLC EWR (718) 600-7910 Total CR/TFP: 8.71/97
Duty start 08:15 Duty: 08:00
10Dec 373 EWR-SEA 09:51 13:00 06:09 9CN 6.4/6.4A Block: 06:09
Duty end 13:15 Rest: -
Subtotal CR/TFP: 6.4/6.4A
Sit Pay: 0.0/0.0
Boarding Pay: 0.07/05
Total CR/TFP: 64/69
Created 10Dec2026 15:48 (SEA) by 1055201 1(2)`;

// Trip 002334 Crew Access, Dec 6–8 piece — Sera's Dec 10, 2026 screenshots
// (second chunk; the first chunk repeats the same Dec 6 legs, which is
// what double-counted ground delay to 1092 mins before the duty-group
// dedupe). ETD +9:06 on JNU–ANC is stranded, not ground delay (§21.N).
export const TRIP_002334_FORMAT1 = `Dec 06 06:00 - Dec 10 13:15 (5d)
Trip Pos Stn Layovers
002334 FA SEA ANC SJC EWR
24:39h 19:13h 12:10h
38.1 23:47h
Details
Dec 06 06:52 - Dec 06 07:51
AS 65 Pos AC Block
SEA - KTN FA 73W 1:59h
Dec 06 08:51 - Dec 06 09:45
AS 65 Pos AC Block
KTN - WRG FA 73W 0:54h
Dec 06 10:17 - Dec 06 10:37
AS 65 Pos AC Block
WRG - PSG FA 73W 0:20h
Dec 06 11:39 - Dec 06 12:17
AS 65 Pos AC Block
PSG - JNU FA 73W 0:38h
Dec 06 22:21 - Dec 07 00:02 ETD: +9:06
AS 65 Pos AC Block
JNU - ANC FA 73W 1:41h
Dec 07 00:17 - Dec 08 00:56
ANC - Hotel Captain Cook
24:39h
Dec 08 01:40 - Dec 08 06:09
AS 98 Pos AC Block
ANC - SEA FA 73W 3:29h`;

// Trip 37137 — Dec 11–12, 2026, Crew Access (Sera's paste, Dec 10, 2026).
// The leg range reads "Dec 1112:12" — OCR jammed the day and time
// together, so the leg never parsed: no duty, no block, no boardings,
// and no layover for the Scout title.
export const TRIP_37137_FORMAT1 = `Dec 11 11:12 - Dec 12 23:11 (2d)

- Trip Pos Stn Layovers
Pa
37137 |FD SEA HNL =3
21:20h GN
CR/TFP 15.2 FAR block time 12:24h
CrewToCrew v
EELS Trade Offers

Advertise Remark Trade for one leg each way w/ shorter
legs?

Dec 1112:12 - Dec 11 16:47
& AS 626 Pos AC Block Vv

SEA - HNL|FD 8CE 6:35h
`;

// Trip 46071 — Dec 6–8, 2026, Trip Details page (Sera's paste, Dec 10, 2026).
// Same Dec 6–8 flying as 002334 but its own trip: 3 days, TAFB 48:24.
// This page labels the totals "Sched. / Pay" instead of "CR/TFP" — the
// variant the parser missed ("Trip Summary totals not found") — and its
// Dec 8 boarding reads "00/05" (0.5 with the decimal dropped).
export const TRIP_46071_FORMAT2 = `Trip Information Alaska
Date: 06Dec2026 AIRLINES
Trip Id: 46071
Operates: Only on Sun 06Dec2026 Duty Summary Trip Summary
Day Flight Departure-Arrival Start End Block A/C Cnx PNR CR/TFP
Duty start 06:00 Duty: 19:17 Crew: 1FB 1FC
06Dec 065 SEA-KTN 06:52 07:51 01:59 73W 01:00 21/21 Block: 05:32 Homebase: SEA
06Dec 065 KTN-WRG 08:51 09:45 00:54 73W 00:32 1.0/1.0 Rest: 24:39 Duty Time: 23:45
06Dec 065 WRG-PSG 10:17 10:37 00:20 73W 01:02 1.0/1.0 Subtotal Sched. / Pay: 6.9/6.9 Block Time: 09:01
06Dec 065 PSG-JNU 11:39 12:17 00:38 73W 10:04 1.0/1.0 Sit Pay: 0.0/0.0 Subtotal Sched. / Pay: 149/149
06Dec 065 JNU-ANC 22:21 00:02 01:41 73W 18/18 Boarding Pay: 0.0/2.5 Sit Pay: 0.0/0.0
Duty end 00:17 Total Sched. / Pay: 6.9/9.4 Boarding Pay: 0.0/3.0
Total Sched. / Pay: 149/179
Hotel Captain Cook (907) 276-6000 Trip Days: 3
BAC Limousine and Bus Service (907) 222-2600 TAFB: 48:24
Training Tag:
Duty start 00:56 Duty: 04:28
08Dec 098 ANC-SEA 01:40 06:09 03:29 73W 40/40 Block: 03:29
Duty end 06:24 Rest: -
Subtotal Sched. / Pay: 40/40
Sit Pay: 0.0/0.0
Boarding Pay: 00/05
Total Sched. / Pay: 40/45
Crew on trip - (2)
`;

// Trip 004659 Trip Details as Tesseract actually read it (Dec 10,
// 2026): route separators dropped ("SEAPVR", "PVR.SEA"), days garbled
// ("1Dec", "ec"), colons dropped from times ("1035", "1929", "0518"),
// trip subtotal corrupt ("12/12" for 11.2), "TAFB" read as "TAB".
// Crew name/IDs redacted — the parser ignores them.
export const TRIP_004659_FORMAT2 = `. PS =
22:22 94 TE
. [J Q |
Trip Information Alaska
Date: 11Dec202 AIRLINES
Trip Id: 004659
Operates: Only on Fri 11Dec2026 Duty Summary Trip Summary
Day Fight Departure Arrival Start End Blok AC Cx PNR CRTFP
Duty start 0935 Dury: 06:00 Crew: 1FC
1Dec 1430 SEAPVR 1035 1720  oads 3m 56/56 Block 04:45 Homebase: se
Duty end 17:35 Rest 2151 Duty Time: 1218
Subtotal Sched. / Pay: 56/56 Block Time: 10:03
Sheraton Buganuilas Resort 01:52:32) 226-0404 Sit pay 00/00 Subtotal Sched. / Pay 12/12
Sheraton Buganuilas Resort 3222260404 Boarding Pay: 00/05 Sit pay: 00/00
Total Sched. / Pay. 56/61 Boarding Pay 00/10
Duty start 1526 Duty: 06:18 Total Sched. / Pay: 12/122
ec 1506 PVR.SEA 1 1929 0518 9CE 56/56 Block 05:18 Trip Days: 2
Duty end 19:44 Rest TAB: 34:09
Subtotal Sched. / Pay: 56/56 Training Tag
Sit pay 00/00
Boarding Pay 00/05
Total Sched. / Pay. s6/61
Crew on trip - (1)
Pos Seniorty  CrewlD Name
fc 6072 REDACTED
Rule failures on trip - (0)
Annotations on trip - (0)
sted 10D€c2026 22:22 (SEA) by REDACTED (n`;

// Trip 004659 Trip Details, same screenshot OCR'd at 2x upscale (the
// site's first pass, Dec 10, 2026): clean routes and credits, but
// "TAFB" with no colon ("Rest TAFB 34:09"). Crew name/IDs redacted.
export const TRIP_004659_FORMAT2_CLEAN = `EE
22:22 4 ~ @
. ol ® i
Trip Information aska
Date: 11Dec2026 AIRLINES
Trip Id: 004659
Operates: Only on Fri 11Dec2026 Duty Summary Trip Summary
Day Flight Departure-Arrival Start End Block A/C Cnx PNR CR/TFP
Duty start 09:35 Duty: 06:00 Crew: 1FC
11Dec 1430 SEA-PVR 10:35 17:20 04:45 39M 56/56 Block 04:45 Homebase: SEA
Duty end 17:35 Rest 21:51 Duty Time: 12:18
Subtotal Sched. / Pay: 5.6/5.6 Block Time: 10:03
Sheraton Buganvillas Resort 011-52-(322) 226-0404 Sit Pay: 0.0/0.0 Subtotal Sched. / Pay: 11.2/11.2
Sheraton Buganvillas Resort 3222260404 Boarding Pay: 0.0/0.5 Sit Pay: 0.0/0.0
Total Sched. / Pay: 5.6/6.1 Boarding Pay: 0.0/1.0
Duty start 15:26 Duty: 06:18 Total Sched. / Pay: 11.2/12.2
12Dec 1506 PVR-SEA 16:11 19:29 05:18 9CE 56/56 Block 05:18 Trip Days: 2
Duty end 19:44 Rest TAFB 34:09
Subtotal Sched. / Pay: 5.6/5.6 Training Tag:
Sit Pay: 0.0/0.0
Boarding Pay: 00/05
Total Sched. / Pay: 5.6/6.1
Crew on trip - (1)
Pos Seniority Crew ID Name
FC 6072 REDACTED
Rule failures on trip - (0)
Annotations on trip - (0)
Created 10Dec2026 22:22 (SEA) by REDACTED`;
