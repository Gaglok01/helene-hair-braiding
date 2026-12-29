# Staff calendar

The public site already uses Square's hosted booking page, including service-specific links. Its Cloudflare Pages catalog function is read-only. Do not introduce a separate booking database, add an unauthenticated write API or expose Square credentials.

The staff entry point is `/admin/`, a mobile-friendly French launch page. It links to the official Square Appointments dashboard, where staff sign in with Square and manage the actual calendar. The entry page itself is publicly reachable but contains no client data, credentials or appointment-writing capability. Search indexing is discouraged; security is provided by Square, not by hiding the URL. The public website and checkout are unchanged.

## Acceptance checks (authenticated Square account required)

Before using the portal in production, verify the following with Helene and the actual Denton location:
1. Verify Helene is a bookable team member and can manage the salon calendar. Verify working hours and service durations.
2. From Square, create an all-day personal Busy event on an otherwise available future day. In a separate signed-out browser, open the public booking page and ensure no bookable time for Helene appears on that date. Delete the event and verify baseline availability returns.
3. Create a shorter Busy event and verify that a service overlapping any part of it is unavailable. Verify adjacent suitable slots remain bookable.
4. Create an appointment manually for a consenting test customer or in a separate Square test account, with the appropriate service duration and staff member. Verify the public booking flow cannot book an overlapping slot for that staff member. Cancel the test appointment and verify availability returns where working hours and other events permit.
5. If testing concurrent public bookings, use a controlled test account and only disposable test appointments; never charge or notify real customers. Confirm that conflicting requests cannot both succeed.
6. Square warns staff when a manually entered appointment overlaps another. Staff must not override that warning. Check that no overlapping-service or processing-time setting conflicts with the salon's single-provider policy.
7. If the subscription supports Google Calendar sync, the owner can link a calendar through Square settings. Select import or import/export, use Busy events, wait for synchronization, verify the blocked time on the booking page, and remove the test event in Google Calendar. Do not link an unrelated personal calendar or export client information without the owner's approval.

The tests above are production acceptance procedures, not automated integration tests. No customer appointment, payment, cancellation or calendar settings were changed by this repository update.
