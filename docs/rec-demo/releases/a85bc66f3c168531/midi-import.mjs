var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// node_modules/midi-file/lib/midi-parser.js
var require_midi_parser = __commonJS({
  "node_modules/midi-file/lib/midi-parser.js"(exports, module) {
    function parseMidi2(data) {
      var p = new Parser(data);
      var headerChunk = p.readChunk();
      if (headerChunk.id != "MThd")
        throw "Bad MIDI file.  Expected 'MHdr', got: '" + headerChunk.id + "'";
      var header = parseHeader(headerChunk.data);
      var tracks = [];
      for (var i = 0; !p.eof() && i < header.numTracks; i++) {
        var trackChunk = p.readChunk();
        if (trackChunk.id != "MTrk")
          throw "Bad MIDI file.  Expected 'MTrk', got: '" + trackChunk.id + "'";
        var track = parseTrack(trackChunk.data);
        tracks.push(track);
      }
      return {
        header,
        tracks
      };
    }
    function parseHeader(data) {
      var p = new Parser(data);
      var format = p.readUInt16();
      var numTracks = p.readUInt16();
      var result = {
        format,
        numTracks
      };
      var timeDivision = p.readUInt16();
      if (timeDivision & 32768) {
        result.framesPerSecond = 256 - (timeDivision >> 8);
        result.ticksPerFrame = timeDivision & 255;
      } else {
        result.ticksPerBeat = timeDivision;
      }
      return result;
    }
    function parseTrack(data) {
      var p = new Parser(data);
      var events = [];
      while (!p.eof()) {
        var event = readEvent();
        events.push(event);
      }
      return events;
      var lastEventTypeByte = null;
      function readEvent() {
        var event2 = {};
        event2.deltaTime = p.readVarInt();
        var eventTypeByte = p.readUInt8();
        if ((eventTypeByte & 240) === 240) {
          if (eventTypeByte === 255) {
            event2.meta = true;
            var metatypeByte = p.readUInt8();
            var length = p.readVarInt();
            switch (metatypeByte) {
              case 0:
                event2.type = "sequenceNumber";
                if (length !== 2) throw "Expected length for sequenceNumber event is 2, got " + length;
                event2.number = p.readUInt16();
                return event2;
              case 1:
                event2.type = "text";
                event2.text = p.readString(length);
                return event2;
              case 2:
                event2.type = "copyrightNotice";
                event2.text = p.readString(length);
                return event2;
              case 3:
                event2.type = "trackName";
                event2.text = p.readString(length);
                return event2;
              case 4:
                event2.type = "instrumentName";
                event2.text = p.readString(length);
                return event2;
              case 5:
                event2.type = "lyrics";
                event2.text = p.readString(length);
                return event2;
              case 6:
                event2.type = "marker";
                event2.text = p.readString(length);
                return event2;
              case 7:
                event2.type = "cuePoint";
                event2.text = p.readString(length);
                return event2;
              case 32:
                event2.type = "channelPrefix";
                if (length != 1) throw "Expected length for channelPrefix event is 1, got " + length;
                event2.channel = p.readUInt8();
                return event2;
              case 33:
                event2.type = "portPrefix";
                if (length != 1) throw "Expected length for portPrefix event is 1, got " + length;
                event2.port = p.readUInt8();
                return event2;
              case 47:
                event2.type = "endOfTrack";
                if (length != 0) throw "Expected length for endOfTrack event is 0, got " + length;
                return event2;
              case 81:
                event2.type = "setTempo";
                if (length != 3) throw "Expected length for setTempo event is 3, got " + length;
                event2.microsecondsPerBeat = p.readUInt24();
                return event2;
              case 84:
                event2.type = "smpteOffset";
                if (length != 5) throw "Expected length for smpteOffset event is 5, got " + length;
                var hourByte = p.readUInt8();
                var FRAME_RATES = { 0: 24, 32: 25, 64: 29, 96: 30 };
                event2.frameRate = FRAME_RATES[hourByte & 96];
                event2.hour = hourByte & 31;
                event2.min = p.readUInt8();
                event2.sec = p.readUInt8();
                event2.frame = p.readUInt8();
                event2.subFrame = p.readUInt8();
                return event2;
              case 88:
                event2.type = "timeSignature";
                if (length != 2 && length != 4) throw "Expected length for timeSignature event is 4 or 2, got " + length;
                event2.numerator = p.readUInt8();
                event2.denominator = 1 << p.readUInt8();
                if (length === 4) {
                  event2.metronome = p.readUInt8();
                  event2.thirtyseconds = p.readUInt8();
                } else {
                  event2.metronome = 36;
                  event2.thirtyseconds = 8;
                }
                return event2;
              case 89:
                event2.type = "keySignature";
                if (length != 2) throw "Expected length for keySignature event is 2, got " + length;
                event2.key = p.readInt8();
                event2.scale = p.readUInt8();
                return event2;
              case 127:
                event2.type = "sequencerSpecific";
                event2.data = p.readBytes(length);
                return event2;
              default:
                event2.type = "unknownMeta";
                event2.data = p.readBytes(length);
                event2.metatypeByte = metatypeByte;
                return event2;
            }
          } else if (eventTypeByte == 240) {
            event2.type = "sysEx";
            var length = p.readVarInt();
            event2.data = p.readBytes(length);
            return event2;
          } else if (eventTypeByte == 247) {
            event2.type = "endSysEx";
            var length = p.readVarInt();
            event2.data = p.readBytes(length);
            return event2;
          } else {
            throw "Unrecognised MIDI event type byte: " + eventTypeByte;
          }
        } else {
          var param1;
          if ((eventTypeByte & 128) === 0) {
            if (lastEventTypeByte === null)
              throw "Running status byte encountered before status byte";
            param1 = eventTypeByte;
            eventTypeByte = lastEventTypeByte;
            event2.running = true;
          } else {
            param1 = p.readUInt8();
            lastEventTypeByte = eventTypeByte;
          }
          var eventType = eventTypeByte >> 4;
          event2.channel = eventTypeByte & 15;
          switch (eventType) {
            case 8:
              event2.type = "noteOff";
              event2.noteNumber = param1;
              event2.velocity = p.readUInt8();
              return event2;
            case 9:
              var velocity = p.readUInt8();
              event2.type = velocity === 0 ? "noteOff" : "noteOn";
              event2.noteNumber = param1;
              event2.velocity = velocity;
              if (velocity === 0) event2.byte9 = true;
              return event2;
            case 10:
              event2.type = "noteAftertouch";
              event2.noteNumber = param1;
              event2.amount = p.readUInt8();
              return event2;
            case 11:
              event2.type = "controller";
              event2.controllerType = param1;
              event2.value = p.readUInt8();
              return event2;
            case 12:
              event2.type = "programChange";
              event2.programNumber = param1;
              return event2;
            case 13:
              event2.type = "channelAftertouch";
              event2.amount = param1;
              return event2;
            case 14:
              event2.type = "pitchBend";
              event2.value = param1 + (p.readUInt8() << 7) - 8192;
              return event2;
            default:
              throw "Unrecognised MIDI event type: " + eventType;
          }
        }
      }
    }
    function Parser(data) {
      this.buffer = data;
      this.bufferLen = this.buffer.length;
      this.pos = 0;
    }
    Parser.prototype.eof = function() {
      return this.pos >= this.bufferLen;
    };
    Parser.prototype.readUInt8 = function() {
      var result = this.buffer[this.pos];
      this.pos += 1;
      return result;
    };
    Parser.prototype.readInt8 = function() {
      var u = this.readUInt8();
      if (u & 128)
        return u - 256;
      else
        return u;
    };
    Parser.prototype.readUInt16 = function() {
      var b0 = this.readUInt8(), b1 = this.readUInt8();
      return (b0 << 8) + b1;
    };
    Parser.prototype.readInt16 = function() {
      var u = this.readUInt16();
      if (u & 32768)
        return u - 65536;
      else
        return u;
    };
    Parser.prototype.readUInt24 = function() {
      var b0 = this.readUInt8(), b1 = this.readUInt8(), b2 = this.readUInt8();
      return (b0 << 16) + (b1 << 8) + b2;
    };
    Parser.prototype.readInt24 = function() {
      var u = this.readUInt24();
      if (u & 8388608)
        return u - 16777216;
      else
        return u;
    };
    Parser.prototype.readUInt32 = function() {
      var b0 = this.readUInt8(), b1 = this.readUInt8(), b2 = this.readUInt8(), b3 = this.readUInt8();
      return (b0 << 24) + (b1 << 16) + (b2 << 8) + b3;
    };
    Parser.prototype.readBytes = function(len) {
      var bytes = this.buffer.slice(this.pos, this.pos + len);
      this.pos += len;
      return bytes;
    };
    Parser.prototype.readString = function(len) {
      var bytes = this.readBytes(len);
      return String.fromCharCode.apply(null, bytes);
    };
    Parser.prototype.readVarInt = function() {
      var result = 0;
      while (!this.eof()) {
        var b = this.readUInt8();
        if (b & 128) {
          result += b & 127;
          result <<= 7;
        } else {
          return result + b;
        }
      }
      return result;
    };
    Parser.prototype.readChunk = function() {
      var id = this.readString(4);
      var length = this.readUInt32();
      var data = this.readBytes(length);
      return {
        id,
        length,
        data
      };
    };
    module.exports = parseMidi2;
  }
});

// node_modules/midi-file/lib/midi-writer.js
var require_midi_writer = __commonJS({
  "node_modules/midi-file/lib/midi-writer.js"(exports, module) {
    function writeMidi(data, opts) {
      if (typeof data !== "object")
        throw "Invalid MIDI data";
      opts = opts || {};
      var header = data.header || {};
      var tracks = data.tracks || [];
      var i, len = tracks.length;
      var w = new Writer();
      writeHeader(w, header, len);
      for (i = 0; i < len; i++) {
        writeTrack(w, tracks[i], opts);
      }
      return w.buffer;
    }
    function writeHeader(w, header, numTracks) {
      var format = header.format == null ? 1 : header.format;
      var timeDivision = 128;
      if (header.timeDivision) {
        timeDivision = header.timeDivision;
      } else if (header.ticksPerFrame && header.framesPerSecond) {
        timeDivision = -(header.framesPerSecond & 255) << 8 | header.ticksPerFrame & 255;
      } else if (header.ticksPerBeat) {
        timeDivision = header.ticksPerBeat & 32767;
      }
      var h = new Writer();
      h.writeUInt16(format);
      h.writeUInt16(numTracks);
      h.writeUInt16(timeDivision);
      w.writeChunk("MThd", h.buffer);
    }
    function writeTrack(w, track, opts) {
      var t = new Writer();
      var i, len = track.length;
      var eventTypeByte = null;
      for (i = 0; i < len; i++) {
        if (opts.running === false || !opts.running && !track[i].running) eventTypeByte = null;
        eventTypeByte = writeEvent(t, track[i], eventTypeByte, opts.useByte9ForNoteOff);
      }
      w.writeChunk("MTrk", t.buffer);
    }
    function writeEvent(w, event, lastEventTypeByte, useByte9ForNoteOff) {
      var type = event.type;
      var deltaTime = event.deltaTime;
      var text = event.text || "";
      var data = event.data || [];
      var eventTypeByte = null;
      w.writeVarInt(deltaTime);
      switch (type) {
        // meta events
        case "sequenceNumber":
          w.writeUInt8(255);
          w.writeUInt8(0);
          w.writeVarInt(2);
          w.writeUInt16(event.number);
          break;
        case "text":
          w.writeUInt8(255);
          w.writeUInt8(1);
          w.writeVarInt(text.length);
          w.writeString(text);
          break;
        case "copyrightNotice":
          w.writeUInt8(255);
          w.writeUInt8(2);
          w.writeVarInt(text.length);
          w.writeString(text);
          break;
        case "trackName":
          w.writeUInt8(255);
          w.writeUInt8(3);
          w.writeVarInt(text.length);
          w.writeString(text);
          break;
        case "instrumentName":
          w.writeUInt8(255);
          w.writeUInt8(4);
          w.writeVarInt(text.length);
          w.writeString(text);
          break;
        case "lyrics":
          w.writeUInt8(255);
          w.writeUInt8(5);
          w.writeVarInt(text.length);
          w.writeString(text);
          break;
        case "marker":
          w.writeUInt8(255);
          w.writeUInt8(6);
          w.writeVarInt(text.length);
          w.writeString(text);
          break;
        case "cuePoint":
          w.writeUInt8(255);
          w.writeUInt8(7);
          w.writeVarInt(text.length);
          w.writeString(text);
          break;
        case "channelPrefix":
          w.writeUInt8(255);
          w.writeUInt8(32);
          w.writeVarInt(1);
          w.writeUInt8(event.channel);
          break;
        case "portPrefix":
          w.writeUInt8(255);
          w.writeUInt8(33);
          w.writeVarInt(1);
          w.writeUInt8(event.port);
          break;
        case "endOfTrack":
          w.writeUInt8(255);
          w.writeUInt8(47);
          w.writeVarInt(0);
          break;
        case "setTempo":
          w.writeUInt8(255);
          w.writeUInt8(81);
          w.writeVarInt(3);
          w.writeUInt24(event.microsecondsPerBeat);
          break;
        case "smpteOffset":
          w.writeUInt8(255);
          w.writeUInt8(84);
          w.writeVarInt(5);
          var FRAME_RATES = { 24: 0, 25: 32, 29: 64, 30: 96 };
          var hourByte = event.hour & 31 | FRAME_RATES[event.frameRate];
          w.writeUInt8(hourByte);
          w.writeUInt8(event.min);
          w.writeUInt8(event.sec);
          w.writeUInt8(event.frame);
          w.writeUInt8(event.subFrame);
          break;
        case "timeSignature":
          w.writeUInt8(255);
          w.writeUInt8(88);
          w.writeVarInt(4);
          w.writeUInt8(event.numerator);
          var denominator = Math.floor(Math.log(event.denominator) / Math.LN2) & 255;
          w.writeUInt8(denominator);
          w.writeUInt8(event.metronome);
          w.writeUInt8(event.thirtyseconds || 8);
          break;
        case "keySignature":
          w.writeUInt8(255);
          w.writeUInt8(89);
          w.writeVarInt(2);
          w.writeInt8(event.key);
          w.writeUInt8(event.scale);
          break;
        case "sequencerSpecific":
          w.writeUInt8(255);
          w.writeUInt8(127);
          w.writeVarInt(data.length);
          w.writeBytes(data);
          break;
        case "unknownMeta":
          if (event.metatypeByte != null) {
            w.writeUInt8(255);
            w.writeUInt8(event.metatypeByte);
            w.writeVarInt(data.length);
            w.writeBytes(data);
          }
          break;
        // system-exclusive
        case "sysEx":
          w.writeUInt8(240);
          w.writeVarInt(data.length);
          w.writeBytes(data);
          break;
        case "endSysEx":
          w.writeUInt8(247);
          w.writeVarInt(data.length);
          w.writeBytes(data);
          break;
        // channel events
        case "noteOff":
          var noteByte = useByte9ForNoteOff !== false && event.byte9 || useByte9ForNoteOff && event.velocity == 0 ? 144 : 128;
          eventTypeByte = noteByte | event.channel;
          if (eventTypeByte !== lastEventTypeByte) w.writeUInt8(eventTypeByte);
          w.writeUInt8(event.noteNumber);
          w.writeUInt8(event.velocity);
          break;
        case "noteOn":
          eventTypeByte = 144 | event.channel;
          if (eventTypeByte !== lastEventTypeByte) w.writeUInt8(eventTypeByte);
          w.writeUInt8(event.noteNumber);
          w.writeUInt8(event.velocity);
          break;
        case "noteAftertouch":
          eventTypeByte = 160 | event.channel;
          if (eventTypeByte !== lastEventTypeByte) w.writeUInt8(eventTypeByte);
          w.writeUInt8(event.noteNumber);
          w.writeUInt8(event.amount);
          break;
        case "controller":
          eventTypeByte = 176 | event.channel;
          if (eventTypeByte !== lastEventTypeByte) w.writeUInt8(eventTypeByte);
          w.writeUInt8(event.controllerType);
          w.writeUInt8(event.value);
          break;
        case "programChange":
          eventTypeByte = 192 | event.channel;
          if (eventTypeByte !== lastEventTypeByte) w.writeUInt8(eventTypeByte);
          w.writeUInt8(event.programNumber);
          break;
        case "channelAftertouch":
          eventTypeByte = 208 | event.channel;
          if (eventTypeByte !== lastEventTypeByte) w.writeUInt8(eventTypeByte);
          w.writeUInt8(event.amount);
          break;
        case "pitchBend":
          eventTypeByte = 224 | event.channel;
          if (eventTypeByte !== lastEventTypeByte) w.writeUInt8(eventTypeByte);
          var value14 = 8192 + event.value;
          var lsb14 = value14 & 127;
          var msb14 = value14 >> 7 & 127;
          w.writeUInt8(lsb14);
          w.writeUInt8(msb14);
          break;
        default:
          throw "Unrecognized event type: " + type;
      }
      return eventTypeByte;
    }
    function Writer() {
      this.buffer = [];
    }
    Writer.prototype.writeUInt8 = function(v) {
      this.buffer.push(v & 255);
    };
    Writer.prototype.writeInt8 = Writer.prototype.writeUInt8;
    Writer.prototype.writeUInt16 = function(v) {
      var b0 = v >> 8 & 255, b1 = v & 255;
      this.writeUInt8(b0);
      this.writeUInt8(b1);
    };
    Writer.prototype.writeInt16 = Writer.prototype.writeUInt16;
    Writer.prototype.writeUInt24 = function(v) {
      var b0 = v >> 16 & 255, b1 = v >> 8 & 255, b2 = v & 255;
      this.writeUInt8(b0);
      this.writeUInt8(b1);
      this.writeUInt8(b2);
    };
    Writer.prototype.writeInt24 = Writer.prototype.writeUInt24;
    Writer.prototype.writeUInt32 = function(v) {
      var b0 = v >> 24 & 255, b1 = v >> 16 & 255, b2 = v >> 8 & 255, b3 = v & 255;
      this.writeUInt8(b0);
      this.writeUInt8(b1);
      this.writeUInt8(b2);
      this.writeUInt8(b3);
    };
    Writer.prototype.writeInt32 = Writer.prototype.writeUInt32;
    Writer.prototype.writeBytes = function(arr) {
      this.buffer = this.buffer.concat(Array.prototype.slice.call(arr, 0));
    };
    Writer.prototype.writeString = function(str) {
      var i, len = str.length, arr = [];
      for (i = 0; i < len; i++) {
        arr.push(str.codePointAt(i));
      }
      this.writeBytes(arr);
    };
    Writer.prototype.writeVarInt = function(v) {
      if (v < 0) throw "Cannot write negative variable-length integer";
      if (v <= 127) {
        this.writeUInt8(v);
      } else {
        var i = v;
        var bytes = [];
        bytes.push(i & 127);
        i >>= 7;
        while (i) {
          var b = i & 127 | 128;
          bytes.push(b);
          i >>= 7;
        }
        this.writeBytes(bytes.reverse());
      }
    };
    Writer.prototype.writeChunk = function(id, data) {
      this.writeString(id);
      this.writeUInt32(data.length);
      this.writeBytes(data);
    };
    module.exports = writeMidi;
  }
});

// node_modules/midi-file/index.js
var require_midi_file = __commonJS({
  "node_modules/midi-file/index.js"(exports) {
    exports.parseMidi = require_midi_parser();
    exports.writeMidi = require_midi_writer();
  }
});

// src/midi-import.mjs
var import_midi_file = __toESM(require_midi_file(), 1);

// src/events.mjs
function normalizeNoteEvents(notes, durationSeconds) {
  if (!Array.isArray(notes) || !Number.isFinite(durationSeconds) || durationSeconds <= 0) throw new Error("Invalid note-event input.");
  return notes.filter((note) => note && Number.isInteger(note.pitchMidi) && note.pitchMidi >= 21 && note.pitchMidi <= 108 && Number.isFinite(note.onsetSeconds) && Number.isFinite(note.offsetSeconds) && note.offsetSeconds > note.onsetSeconds && (note.estimatedStrength === void 0 || Number.isFinite(note.estimatedStrength)) && (note.estimatedVelocity === void 0 || Number.isFinite(note.estimatedVelocity) && note.estimatedVelocity >= 0 && note.estimatedVelocity <= 127)).map((note) => ({
    pitchMidi: note.pitchMidi,
    onsetSeconds: Math.max(0, note.onsetSeconds),
    offsetSeconds: Math.min(durationSeconds, note.offsetSeconds),
    ...note.estimatedStrength === void 0 ? {} : {
      estimatedStrength: note.estimatedStrength,
      ...typeof note.strengthSource === "string" ? { strengthSource: note.strengthSource } : {}
    },
    ...note.estimatedVelocity === void 0 ? {} : {
      estimatedVelocity: note.estimatedVelocity,
      ...typeof note.velocitySource === "string" ? { velocitySource: note.velocitySource } : {}
    }
  })).filter((note) => note.offsetSeconds > note.onsetSeconds).sort((a, b) => a.onsetSeconds - b.onsetSeconds || a.pitchMidi - b.pitchMidi);
}

// src/midi-import.mjs
var fail = (message) => {
  throw new Error(`MIDI laboratory: ${message}`);
};
var sameTempo = (a, b) => Math.abs(a - b) <= 1e-4;
function validateTiming({ tempoBPM, meter } = {}) {
  if (!Number.isFinite(tempoBPM) || tempoBPM <= 0 || ![2, 3, 4].includes(meter?.beats) || meter.beatType !== 4) {
    fail("provide a positive quarter-note tempo and constant 2/4, 3/4 or 4/4 meter.");
  }
}
function isAtScoreOrigin(element) {
  const measure = element.closest("measure");
  if (measure?.parentElement?.localName !== "part" || measure !== measure.parentElement.firstElementChild) return false;
  let child = element;
  while (child.parentElement !== measure) child = child.parentElement;
  return ![...measure.children].slice(0, [...measure.children].indexOf(child)).some((previous) => ["note", "backup", "forward"].includes(previous.localName));
}
function readReferenceTiming(xml) {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror") || doc.documentElement.localName !== "score-partwise") {
    fail("provide uncompressed, well-formed score-partwise MusicXML.");
  }
  const parts = [...doc.querySelectorAll("score-partwise > part")];
  const times = [...doc.querySelectorAll("attributes > time")];
  if (!parts.length || parts.some((part) => !times.some((time) => time.closest("part") === part && isAtScoreOrigin(time)))) {
    fail("MusicXML must declare meter at score zero in every part.");
  }
  const meters = times.map((time) => {
    if (time.querySelectorAll("beats").length !== 1 || time.querySelectorAll("beat-type").length !== 1) {
      fail("additive or unspecified meters are unsupported.");
    }
    return { beats: Number(time.querySelector("beats").textContent), beatType: Number(time.querySelector("beat-type").textContent) };
  });
  const meter = meters[0];
  if (meters.some((other) => other.beats !== meter.beats || other.beatType !== meter.beatType)) fail("meter changes are unsupported.");
  const sounds = [...doc.querySelectorAll("sound[tempo]")];
  const metronomes = [...doc.querySelectorAll("metronome")];
  const tempoElements = [...sounds, ...metronomes];
  for (const element of tempoElements) {
    const offsets = [
      ...element.closest("direction")?.children ?? [],
      ...element.localName === "sound" ? element.children : []
    ].filter((child) => child.localName === "offset");
    if (offsets.some((offset) => !Number.isFinite(Number(offset.textContent)) || Number(offset.textContent) !== 0)) {
      fail("offset tempo declarations are unsupported; declare initial tempo at score zero.");
    }
  }
  if (!tempoElements.some(isAtScoreOrigin)) fail("MusicXML must declare initial tempo at score zero.");
  const tempos = sounds.map((sound) => Number(sound.getAttribute("tempo")));
  for (const metronome of metronomes) {
    if (metronome.querySelector("beat-unit")?.textContent.trim() !== "quarter" || metronome.querySelector("beat-unit-dot")) {
      if (!metronome.closest("direction")?.querySelector("sound[tempo]")) fail("use a quarter-note metronome or explicit sound tempo.");
    } else tempos.push(Number(metronome.querySelector("per-minute")?.textContent));
  }
  const tempoBPM = tempos[0];
  validateTiming({ tempoBPM, meter });
  if (tempos.some((tempo) => !Number.isFinite(tempo) || !sameTempo(tempo, tempoBPM))) fail("conflicting tempos or tempo changes are unsupported.");
  return { tempoBPM, meter: { ...meter } };
}
function validateTrackEvents(bytes, start, end) {
  let cursor = start, runningStatus = 0;
  const byte = () => {
    if (cursor >= end) fail("truncated MIDI event.");
    return bytes[cursor++];
  };
  const variableLength = () => {
    let value = 0;
    for (let count = 0; count < 4; count++) {
      const next = byte();
      value = value * 128 + (next & 127);
      if (!(next & 128)) return value;
    }
    fail("MIDI variable-length quantities must fit in four bytes.");
  };
  while (cursor < end) {
    variableLength();
    let status = byte();
    if (status < 128) {
      if (!runningStatus) fail("MIDI running status has no preceding channel status.");
      cursor--;
      status = runningStatus;
    }
    if (status < 240) {
      runningStatus = status;
      const count = [192, 208].includes(status & 240) ? 1 : 2;
      for (let index = 0; index < count; index++) if (byte() >= 128) fail("invalid MIDI channel data byte.");
    } else {
      runningStatus = 0;
      let type;
      if (status === 255) {
        type = byte();
        if (type >= 128) fail("invalid MIDI metadata type.");
      } else if (![240, 247].includes(status)) fail("unsupported MIDI system event.");
      const length = variableLength();
      if (cursor + length > end) fail("truncated MIDI event payload.");
      if (type === 88 && length >= 2 && bytes[cursor + 1] !== 2) fail("MIDI meter denominator must be four.");
      cursor += length;
    }
  }
}
function parseChecked(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 14) fail("invalid or truncated MIDI header.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (tag(0) !== "MThd" || view.getUint32(4) !== 6) fail("unsupported MIDI header.");
  const format = view.getUint16(8), count = view.getUint16(10), division = view.getUint16(12);
  if (![0, 1].includes(format) || !count || format === 0 && count !== 1) fail("only MIDI formats 0 and 1 are supported.");
  if (!division || division & 32768) fail("SMPTE timing is unsupported; use ticks per quarter note.");
  let cursor = 14;
  for (let track = 0; track < count; track++) {
    if (cursor + 8 > bytes.length || tag(cursor) !== "MTrk") fail("missing MIDI track.");
    const length = view.getUint32(cursor + 4);
    cursor += 8 + length;
    if (!length || cursor > bytes.length) fail("truncated MIDI track.");
    validateTrackEvents(bytes, cursor - length, cursor);
  }
  if (cursor !== bytes.length) fail("unexpected bytes after MIDI tracks.");
  try {
    return (0, import_midi_file.parseMidi)(bytes);
  } catch {
    fail("malformed MIDI events.");
  }
}
function decodeMidiEvents(bytes, timing, { scoreOriginTick = 0 } = {}) {
  validateTiming(timing);
  if (!Number.isSafeInteger(scoreOriginTick) || scoreOriginTick < 0) fail("score origin must be a nonnegative MIDI tick.");
  const midi = parseChecked(bytes), notes = [];
  const ticksPerQuarter = midi.header.ticksPerBeat;
  const tempos = midi.tracks.flat().filter((event) => event.type === "setTempo");
  const microsecondsPerQuarter = tempos[0]?.microsecondsPerBeat ?? 6e7 / timing.tempoBPM;
  if (tempos.some((event) => !Number.isInteger(event.microsecondsPerBeat) || event.microsecondsPerBeat <= 0 || event.microsecondsPerBeat !== microsecondsPerQuarter || Math.abs(event.microsecondsPerBeat - 6e7 / timing.tempoBPM) > 1)) {
    fail("MIDI tempo disagrees with the reference or changes during playback.");
  }
  const secondsPerTick = microsecondsPerQuarter / 1e6 / ticksPerQuarter;
  let endTick = 0, hasInitialTempo = false;
  for (const track of midi.tracks) {
    let tick = 0;
    const active = /* @__PURE__ */ new Map();
    if (track.at(-1)?.type !== "endOfTrack") fail("every track must end with an end-of-track event.");
    for (const [index, event] of track.entries()) {
      tick += event.deltaTime;
      if (!Number.isSafeInteger(event.deltaTime) || event.deltaTime < 0 || !Number.isSafeInteger(tick)) fail("invalid MIDI event timing.");
      if (event.type === "setTempo" && tick === 0) hasInitialTempo = true;
      if (event.type === "endOfTrack" && index !== track.length - 1) fail("events after end-of-track are unsupported.");
      if (event.type === "timeSignature" && (event.numerator !== timing.meter.beats || event.denominator !== timing.meter.beatType)) {
        fail("MIDI meter disagrees with the reference or changes during playback.");
      }
      if (event.type === "smpteOffset" || event.type === "pitchBend" && event.value !== 0 || event.type === "controller" && [64, 66, 69].includes(event.controllerType) && event.value >= 64) {
        fail("SMPTE offsets, pitch bends and sustained-pedal playback are unsupported.");
      }
      if (!["noteOn", "noteOff"].includes(event.type)) continue;
      if (!Number.isInteger(event.channel) || event.channel < 0 || event.channel > 15 || event.channel === 9 || !Number.isInteger(event.noteNumber) || event.noteNumber < 21 || event.noteNumber > 108 || !Number.isInteger(event.velocity) || event.velocity < 0 || event.velocity > 127) fail("invalid or non-piano MIDI note.");
      const key = `${event.channel}:${event.noteNumber}`;
      const queue = active.get(key) ?? [];
      if (event.type === "noteOn") {
        queue.push({ tick, velocity: event.velocity });
        active.set(key, queue);
      } else {
        const attack = queue.shift();
        if (!attack || attack.tick < scoreOriginTick || tick <= attack.tick) fail("unmatched, zero-length or pre-origin MIDI note.");
        notes.push({
          pitchMidi: event.noteNumber,
          onsetSeconds: (attack.tick - scoreOriginTick) * secondsPerTick,
          offsetSeconds: (tick - scoreOriginTick) * secondsPerTick,
          estimatedVelocity: attack.velocity,
          velocitySource: "midi"
        });
      }
    }
    if ([...active.values()].some((queue) => queue.length)) fail("MIDI contains notes without releases.");
    endTick = Math.max(endTick, tick);
  }
  if (tempos.length && !hasInitialTempo && microsecondsPerQuarter !== 5e5) {
    fail("a non-default MIDI tempo must be declared at tick zero; an initial tempo change is unsupported.");
  }
  const durationSeconds = (endTick - scoreOriginTick) * secondsPerTick;
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) fail("MIDI must retain a positive timeline duration, including silence.");
  return {
    schemaVersion: 1,
    timeUnit: "seconds",
    timeOrigin: "score-start",
    durationSeconds,
    tempoBPM: timing.tempoBPM,
    meter: { ...timing.meter },
    alignment: { scoreOriginTick, ticksPerQuarter, policy: "Declared MIDI tick is score zero; leading silence is retained." },
    notes: normalizeNoteEvents(notes, durationSeconds)
  };
}
async function importMidiPair({ midiFile, musicXMLFile, scoreOriginTick = 0 }) {
  if (!(midiFile instanceof Blob) || !(musicXMLFile instanceof Blob)) fail("select a MIDI file and its reference MusicXML file.");
  const [midiBytes, xmlBytes] = await Promise.all([midiFile.arrayBuffer(), musicXMLFile.arrayBuffer()]);
  let referenceMusicXML;
  try {
    referenceMusicXML = new TextDecoder("utf-8", { fatal: true }).decode(xmlBytes);
  } catch {
    fail("reference MusicXML must be uncompressed UTF-8.");
  }
  const timing = readReferenceTiming(referenceMusicXML);
  return {
    sources: { midi: midiFile, musicXML: musicXMLFile },
    referenceMusicXML,
    handoff: decodeMidiEvents(new Uint8Array(midiBytes), timing, { scoreOriginTick })
  };
}
export {
  decodeMidiEvents,
  importMidiPair,
  readReferenceTiming
};
