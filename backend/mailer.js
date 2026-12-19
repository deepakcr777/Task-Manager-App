const nodemailer = require('nodemailer');

const transport = process.env.SMTP_HOST
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    })
  : null;

exports.sendResetEmail = async (user, link) => {
  if (!transport) {
    console.log(`[mail disabled] Password reset link for ${user.email}: ${link}`);
    return;
  }
  await transport.sendMail({
    from: process.env.MAIL_FROM || 'Taskflow <no-reply@example.com>',
    to: user.email,
    subject: 'Reset your Taskflow password',
    text: `Hi ${user.full_name},\n\nUse this link within 1 hour to choose a new password:\n${link}\n\nIf you didn't ask for this, you can ignore this email.`,
  });
};
