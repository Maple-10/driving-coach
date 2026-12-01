# Putting Glance online with Google Cloud

The app uses **Firebase**, which is Google Cloud's toolkit for apps. Everything below fits Firebase's free plan, so you don't need a credit card. About 10 minutes of clicking.

## 1. Create the project

1. Go to **console.firebase.google.com** and sign in with your Google account.
2. Click **Create a project**. Name it `glance` (or `glance-app` if that is taken). It becomes part of your link, like glance-app.web.app.
3. You can turn off Google Analytics. It isn't needed.

## 2. Add the web app

1. On the project's home page, click the **Web** icon (`</>`).
2. Nickname: `Glance`. Tick **Also set up Firebase Hosting**.
3. Firebase shows a block of code starting `const firebaseConfig = {`. **Copy just that block** and send it to Claude. These settings are not secret. They only say which project the app talks to.
4. Click through the remaining steps without running any commands.

## 3. Turn on sign-in

1. In the left menu: **Build → Authentication → Get started**.
2. Under **Sign-in method**, turn on **Google** (choose your email as the support email) and **Email/Password**.

## 4. Create the database

1. **Build → Firestore Database → Create database**.
2. Location: **northamerica-northeast2 (Toronto)**, so data stays in Canada.
3. Start in **production mode**. The app's own rules, which only let people see their own drives, are added when it's deployed.

## 5. Deploy

Claude deploys from your computer. You approve one Google sign-in in your browser, and the app goes live at:

`https://<your-project-id>.web.app`

Open that link on your phone, then use **Share → Add to Home Screen** on iPhone or **Install app** on Android.

## For later (not needed now)

- **Custom domain**: Hosting → Add custom domain.
- **Model training**: Vertex AI on the same Google Cloud project. This needs the pay-as-you-go plan, which comes with free monthly credit.
