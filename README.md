# web-sdk
HSRCPay web SDK: the browser orchestration layer over the generated @hsrcpay/sdk public client. Runs hsrcpay card fields in an iframe and the whole payment flow (prepare, confirm, provider drivers such as Stripe.js, 3D Secure, continue, live events) so a merchant site only calls confirmPayment().
