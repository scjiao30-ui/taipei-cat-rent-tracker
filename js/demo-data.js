import { canonicalRoomName, migrateHistoryEntry } from "./room-names.js";

/**
 * Anonymized demo dataset for public display & GitHub Pages preview.
 * Contains zero real tenant names, room names, or meter readings.
 */

const DEMO_ROOMS = [
  {
    id: "room-a",
    name: "貓窩 A 室",
    tenantName: "王小姐",
    previousMeter: 12100,
    currentMeter: 12220,
    rate: 7,
    rent: 7200,
    paid: true,
  },
  {
    id: "room-b",
    name: "貓窩 B 室",
    tenantName: "林小姐",
    previousMeter: 15400,
    currentMeter: 15640,
    rate: 7,
    rent: 7500,
    paid: true,
  },
  {
    id: "room-c",
    name: "貓窩 C 室",
    tenantName: "張小姐",
    previousMeter: 9800,
    currentMeter: 9890,
    rate: 5,
    rent: 9000,
    paid: false,
  },
  {
    id: "room-d",
    name: "貓窩 D 室",
    tenantName: "李小姐",
    previousMeter: 11250,
    currentMeter: 11365,
    rate: 7,
    rent: 7800,
    paid: false,
  },
];

const DEMO_HISTORY = [
  {
    date: "2025-12-25",
    rooms: { "貓窩 A 室": 8110, "貓窩 B 室": 9110, "貓窩 C 室": 9350, "貓窩 D 室": 8440 },
    total: 35010,
  },
  {
    date: "2026-01-25",
    rooms: { "貓窩 A 室": 8180, "貓窩 B 室": 9250, "貓窩 C 室": 9410, "貓窩 D 室": 8510 },
    total: 35350,
  },
  {
    date: "2026-02-25",
    rooms: { "貓窩 A 室": 8075, "貓窩 B 室": 8970, "貓窩 C 室": 9390, "貓窩 D 室": 8405 },
    total: 34840,
  },
  {
    date: "2026-03-26",
    rooms: { "貓窩 A 室": 8120, "貓窩 B 室": 9040, "貓窩 C 室": 9405, "貓窩 D 室": 8430 },
    total: 34995,
  },
  {
    date: "2026-04-26",
    rooms: { "貓窩 A 室": 8240, "貓窩 B 室": 9290, "貓窩 C 室": 9440, "貓窩 D 室": 8520 },
    total: 35490,
  },
  {
    date: "2026-05-30",
    rooms: { "貓窩 A 室": 8410, "貓窩 B 室": 9620, "貓窩 C 室": 9500, "貓窩 D 室": 8640 },
    total: 36170,
  },
  {
    date: "2026-06-26",
    rooms: { "貓窩 A 室": 8480, "貓窩 B 室": 9710, "貓窩 C 室": 9580, "貓窩 D 室": 8695 },
    total: 36465,
  },
  {
    date: "2026-07-26",
    rooms: { "貓窩 A 室": 8690, "貓窩 B 室": 10050, "貓窩 C 室": 9740, "貓窩 D 室": 8830 },
    total: 37310,
  },
  {
    date: "2026-08-28",
    rooms: { "貓窩 A 室": 8810, "貓窩 B 室": 10220, "貓窩 C 室": 9820, "貓窩 D 室": 8915 },
    total: 37765,
  },
  {
    date: "2026-09-26",
    rooms: { "貓窩 A 室": 8395, "貓窩 B 室": 9680, "貓窩 C 室": 9610, "貓窩 D 室": 8655 },
    total: 36340,
  },
  {
    date: "2026-10-26",
    rooms: { "貓窩 A 室": 8190, "貓窩 B 室": 9420, "貓窩 C 室": 9515, "貓窩 D 室": 8570 },
    total: 35695,
  },
  {
    date: "2026-11-28",
    rooms: { "貓窩 A 室": 8040, "貓窩 B 室": 9180, "貓窩 C 室": 9450, "貓窩 D 室": 8605 },
    total: 35275,
  },
];

/**
 * Creates a fresh anonymized demo state for first-time visitors or reset.
 *
 * @returns {object}
 */
export function createDemoState() {
  return {
    version: 1,
    mode: "demo",
    billingDate: "2026-11-28",
    smsFooter: "",
    rooms: DEMO_ROOMS.map((room) => ({ ...room, name: canonicalRoomName(room.name) })),
    history: DEMO_HISTORY.map(migrateHistoryEntry),
  };
}
