import Ffmpeg from 'fluent-ffmpeg';
import * as fs from 'fs';
import { execSync } from 'child_process';
import * as readline from 'readline-sync';
import * as convert from 'xml-js';
import * as internalIp from 'internal-ip';
import { PulseAudio, PA_SAMPLE_FORMAT, sampleSize } from 'pulseaudio.js';
 
let config;
const audioIn = new PulseAudio();

try {
  // If config.json file doesn't exits, run setup routine
  if (!fs.existsSync("./config.json")) {
    let hwInfo = Object.create(null);
    config = Object.create(null);

    console.info("No previous configuration detected, initiating setup");

    // Get an array of PulseAudio capture cards
    await audioIn.connect();
    let soundCards = await audioIn.getAllSources();
    hwInfo["soundCards"] = soundCards;

    // Select Audio Card for Input
    console.info("Select an audio card to use as your input source:");
    soundCards.forEach((card, index) => console.info("\t" + index.toString() + " : " + card.name));

    let soundCardIndex = readline.question("Enter an option (0 - " + (soundCards.length -1) + "): ");
    config["soundCard"] = soundCards[+soundCardIndex];

    // // Find Capture Parameters for Selected Sound Card
    // hwInfo["capture"] = cardInfo.get(config.soundCard, cardInfo.CAPTURE);

    // // Select Sample Rate for Input
    // console.info("Select sample rate for audio capture:");
    // hwInfo.capture.sampleRates.forEach((rate, index) => console.info("\t" + index.toString() + " : " + rate));

    // let sampleRateIndex = readline.question("Enter an option (0 - " + (hwInfo.capture.sampleRates.length -1) + "): ");
    // config["sampleRate"] = hwInfo.capture.sampleRates[sampleRateIndex];

    // // Sample Format for Input
    // console.info("Select sample format for audio capture:");
    // hwInfo.capture.sampleFormats.forEach((format, index) => console.info("\t" + index.toString() + " : " + format));

    // let sampleFormatIndex = readline.question("Enter an option (0 - " + (hwInfo.capture.sampleFormats.length -1) + "): ");
    // config["sampleArecordFmt"] = hwInfo.capture.sampleFormats[sampleFormatIndex];
    // config["sampleFfmpegFmt"] = config.sampleArecordFmt.toString().split("_")[0].toLowerCase();

    // // Channels for Input
    // console.info("Select number of channels for audio capture:");
    // config["channels"] = readline.question("Enter an option (1 - " + hwInfo.capture.channels[0] + "): ").toString();

    // Check for default icecast2 config file location
    if(fs.existsSync("/etc/icecast2/icecast.xml")) {
      const xml = execSync("sudo cat /etc/icecast2/icecast.xml").toString('utf8');
      const icecastSettings = JSON.parse(convert.xml2json(xml,{compact: true, spaces: 2, textKey: "text"}));
      config["icecastPort"] = icecastSettings.icecast["listen-socket"].port.text;

      // If an existing mount point exists, copy its settings for mount address and password
      if(icecastSettings.icecast.mount) {
        config["icecastMnt"] = icecastSettings.icecast.mount["mount-name"].text;
        config["icecastPswd"] = icecastSettings.icecast.mount.password.text;
      } else {
        config["icecastMnt"] = '/vinyl';
        config["icecastPswd"] = icecastSettings.icecast.authentication["source-password"].text;
      }
    } else {
      // TODO : User Input for these values

      // Defaults
      config["icecastMnt"] = '/vinyl';
      config["icecastPswd"] = 'hackme';
      config["icecastPort"] = '9240';
    }

    // Write remaining config values to JSON
    config["pipeAudioCodec"] = 'wav';
    config["streamAudioCodec"] = 'flac';
    config["streamContainer"] = 'ogg';

    // Write configs JSON to file
    fs.writeFileSync("./hwInfo.json", JSON.stringify(hwInfo, null, 2));
    fs.writeFileSync("./config.json", JSON.stringify(config, null, 2));
  } else {
    config = require("./config.json");
  }

} catch (err) {
  console.error(err);
  process.exit(1);
}

// If an option is not given, the default value will be used.
// const arecordOptions = {
//   device: config.soundCard,           // Recording device to use.
//   channels: config.channels,          // Channel count.
//   format: config.sampleArecordFmt,    // Encoding type. (only for `arecord`)
//   rate: config.sampleRate,            // Sample rate.
//   type: config.pipeAudioCodec,        // Format type.
// };

const rate = 48000;
const channels = 2;
const format = PA_SAMPLE_FORMAT.S24LE;
const sampleSpec = {
  rate,            // Sample rate.
  channels,        // Channel count.
  format           // Encoding type. (only for `arecord`)
};

// const sampleSpec = {
//   rate: config.sampleRate,            // Sample rate.
//   channels: config.channels,          // Channel count.
//   format: config.sampleArecordFmt     // Encoding type. (only for `arecord`)
// };


// Create an new Arecord instance to capture input audio.
// let audioIn = new Arecord(arecordOptions, console);
let recordStream = await audioIn.createRecordStream({ sampleSpec });

// Encode uncompressed audio and send it to icecast server via FFMPEG
Ffmpeg(recordStream)
    // .inputFormat(config.pipeAudioCodec)
    .inputFormat("pcm")
    .outputOptions([
      "-acodec " + config.streamAudioCodec,
      "-compression_level 0",
      "-frame_size 4096",
      // "-sample_fmt " + config.sampleFfmpegFmt,
      "-sample_fmt " + "pcm",
      "-ac " + config.channels,
      "-ar " + config.sampleRate,
      "-f " + config.streamContainer,
      "-content_type audio/" + config.streamContainer,
    ])
    .output(`icecast://source:${config.icecastPswd}@localhost:${config.icecastPort}${config.icecastMnt}`)
    .run();

// Capture ^C to exit properly
process.on("SIGINT", async () => {
  console.log("");
  await audioIn.disconnect();
  process.exit(0);
});

// Output current streaming address for other devices on the local network
console.log(`Streaming live FLAC audio to icecast radio at ` +
    `http://${internalIp.v4.sync()}:${config.icecastPort}${config.icecastMnt}`);
