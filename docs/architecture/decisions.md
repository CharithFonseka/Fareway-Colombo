# Architecture decisions

Status: Accepted on 2026-11-22

## System boundary

The customer and staff web app and the room boy Android app use one backend API
and one PostgreSQL database. Customers use browser-based QR ordering. Only staff
have password-based accounts.

## Guest stays and folio

Until a hotel system API is available, staff maintain the active-stay list.
The system records guest folio charges for posting at checkout. A later
integration may automate the exchange with the hotel system.

## Customer access

A room QR code identifies its room. Viewing or cancelling a guest order also
requires a code specific to the current stay. Corporate invoice links are sent
only to the registered company email.

## Order responsibility

The receiving room boy or cashier verifies items and moves an order to
Received. Assigned laundry staff move it to Processing and then Ready.
The room boy or cashier confirms final delivery or collection.

## Pricing and billing

The applicable unit prices are saved when an order is submitted. Verified
quantities determine the bill. Ready shows a calculated preview; the bill is
finalized at handoff. Guest charges go to the folio, while corporate charges
follow the client's daily or monthly invoice cycle.

## Internal laundry and turnaround

Internal laundry is a staff-entered, non-billable category without a customer
QR flow. Turnaround time begins at physical receipt and verification and uses
elapsed clock hours.

## Inputs still needed

The hotel must provide the item price list, tier surcharge formula, tax rate,
notification provider details, and hotel system integration details before
the affected functions are released.
