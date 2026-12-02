const dispatchBlackSms = async (phone, otp, label) => {
    const authKey = process.env.BLACKSMS_AUTH_KEY;
    const senderId = process.env.BLACKSMS_SENDER_ID;
    if (!authKey || !senderId) {
        if (process.env.NODE_ENV === 'production') {
            console.error(`[SMS Service] BlackSMS credentials missing in production (${label} OTP not sent).`);
            return false;
        }
        console.warn(`[SMS Service] BlackSMS credentials missing; skipping real ${label} SMS in non-production.`);
        return true;
    }
    try {
        // BlackSMS expects a 10-digit local number without +91
        let numbers = phone.startsWith('+') ? phone.slice(1) : phone;
        if (numbers.startsWith('91') && numbers.length === 12)
            numbers = numbers.slice(2);
        const response = await fetch('https://blacksms.in/sms', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': authKey,
            },
            body: JSON.stringify({
                sender_id: senderId,
                route: '1',
                variables_values: otp,
                numbers,
            }),
        });
        const responseText = await response.text();
        console.log(`[SMS Service] BlackSMS ${label} response (${response.status}):`, responseText);
        if (!response.ok) {
            console.error(`[SMS Service] HTTP Error ${response.status}: Failed to send ${label} OTP via BlackSMS`);
            return false;
        }
        let data;
        try {
            data = JSON.parse(responseText);
        }
        catch {
            return true;
        }
        if (data.return === true || data.status === 1 || data.status === 'success') {
            console.log(`[SMS Service] ${label} OTP dispatched cleanly`);
            return true;
        }
        console.error(`[SMS Service] BlackSMS rejected ${label} request:`, data);
        return false;
    }
    catch (error) {
        console.error(`[SMS Service] Network error contacting BlackSMS (${label}):`, error);
        return false;
    }
};
export const sendOTP = (phone, otp) => dispatchBlackSms(phone, otp, 'auth');
export const sendDeliveryOTP = (phone, otp) => dispatchBlackSms(phone, otp, 'delivery');
//# sourceMappingURL=sms.service.js.map