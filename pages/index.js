/** @jsxRuntime classic */
/** @jsx jsx */

import Head from "next/head";
import { jsx } from "theme-ui";
// import styles from '../styles/Home.module.css';

export default function Home() {
  return (
    <div>
      <Head>
        <title>Create Next App</title>
        <link rel="icon" href="/favicon.ico" />
      </Head>

      <main>
        <h1>
          Welcome to <a href="https://nextjs.org">Next.js!</a>
        </h1>
      </main>

      <footer />
    </div>
  );
}
