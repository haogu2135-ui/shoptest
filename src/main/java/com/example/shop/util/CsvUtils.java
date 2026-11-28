package com.example.shop.util;

import java.util.ArrayList;
import java.util.List;
import java.io.IOException;
import java.io.PushbackReader;
import java.io.Reader;

public final class CsvUtils {
    private CsvUtils() {
    }

    public static List<Record> parseRecords(Reader reader) throws IOException {
        List<Record> records = new ArrayList<>(16);
        PushbackReader pushbackReader = reader instanceof PushbackReader
                ? (PushbackReader) reader
                : new PushbackReader(reader, 1);
        StringBuilder record = new StringBuilder();
        boolean quoted = false;
        int lineNumber = 1;
        int recordStartLine = 1;
        int value;
        Character delimiter = null;

        while ((value = pushbackReader.read()) != -1) {
            char ch = (char) value;
            if (ch == '"') {
                record.append(ch);
                if (quoted) {
                    int next = pushbackReader.read();
                    if (next == '"') {
                        record.append((char) next);
                    } else {
                        quoted = false;
                        if (next != -1) {
                            pushbackReader.unread(next);
                        }
                    }
                } else {
                    quoted = true;
                }
                continue;
            }
            if (ch == '\r' || ch == '\n') {
                String newline = ch == '\r' ? "\r" : "\n";
                if (ch == '\r') {
                    int next = pushbackReader.read();
                    if (next == '\n') {
                        newline = "\r\n";
                    } else if (next != -1) {
                        pushbackReader.unread(next);
                    }
                }
                if (quoted) {
                    record.append(newline);
                } else if (record.length() > 0) {
                    String line = record.toString();
                    if (delimiter == null) {
                        delimiter = detectDelimiter(line);
                    }
                    records.add(new Record(recordStartLine, parseLine(line, delimiter)));
                    record.setLength(0);
                    recordStartLine = lineNumber + 1;
                } else {
                    recordStartLine = lineNumber + 1;
                }
                lineNumber++;
                continue;
            }
            record.append(ch);
        }

        if (quoted) {
            throw new IllegalArgumentException("CSV contains an unterminated quoted field");
        }
        if (record.length() > 0) {
            String line = record.toString();
            if (delimiter == null) {
                delimiter = detectDelimiter(line);
            }
            records.add(new Record(recordStartLine, parseLine(line, delimiter)));
        }
        return records;
    }

    public static List<String> parseLine(String line) {
        return parseLine(line, ',');
    }

    private static List<String> parseLine(String line, char delimiter) {
        List<String> values = new ArrayList<>(8);
        StringBuilder current = new StringBuilder();
        boolean quoted = false;

        for (int i = 0; i < line.length(); i++) {
            char ch = line.charAt(i);
            if (ch == '"') {
                if (quoted && i + 1 < line.length() && line.charAt(i + 1) == '"') {
                    current.append('"');
                    i++;
                } else {
                    quoted = !quoted;
                }
            } else if (ch == delimiter && !quoted) {
                values.add(current.toString());
                current.setLength(0);
            } else {
                current.append(ch);
            }
        }

        values.add(current.toString());
        return values;
    }

    private static char detectDelimiter(String record) {
        int commas = 0;
        int semicolons = 0;
        boolean quoted = false;
        for (int i = 0; i < record.length(); i++) {
            char ch = record.charAt(i);
            if (ch == '"') {
                if (quoted && i + 1 < record.length() && record.charAt(i + 1) == '"') {
                    i++;
                } else {
                    quoted = !quoted;
                }
            } else if (!quoted) {
                if (ch == ',') {
                    commas++;
                } else if (ch == ';') {
                    semicolons++;
                }
            }
        }
        return semicolons > commas ? ';' : ',';
    }

    public static String row(List<?> values) {
        StringBuilder row = new StringBuilder(Math.min(4096, values.size() * 16));
        for (int i = 0; i < values.size(); i++) {
            if (i > 0) {
                row.append(',');
            }
            row.append(escape(values.get(i)));
        }
        return row.toString();
    }

    public static String escape(Object value) {
        if (value == null) {
            return "";
        }
        String text = preventFormulaInjection(String.valueOf(value));
        boolean requiresQuotes = false;
        boolean containsQuote = false;
        for (int i = 0; i < text.length(); i++) {
            char ch = text.charAt(i);
            if (ch == '"') {
                requiresQuotes = true;
                containsQuote = true;
            } else if (ch == ',' || ch == '\r' || ch == '\n') {
                requiresQuotes = true;
            }
        }
        if (requiresQuotes) {
            String escaped = containsQuote ? text.replace("\"", "\"\"") : text;
            return "\"" + escaped + "\"";
        }
        return text;
    }

    private static String preventFormulaInjection(String value) {
        if (value.isEmpty()) {
            return value;
        }
        char leading = value.charAt(0);
        if (leading == '=' || leading == '+' || leading == '-' || leading == '@'
                || leading == '\t' || leading == '\r') {
            return "'" + value;
        }
        int firstNonWhitespace = 0;
        while (firstNonWhitespace < value.length() && Character.isWhitespace(value.charAt(firstNonWhitespace))) {
            firstNonWhitespace++;
        }
        if (firstNonWhitespace >= value.length()) {
            return value;
        }
        char first = value.charAt(firstNonWhitespace);
        return first == '=' || first == '+' || first == '-' || first == '@'
                ? "'" + value
                : value;
    }

    public static final class Record {
        private final int lineNumber;
        private final List<String> values;

        private Record(int lineNumber, List<String> values) {
            this.lineNumber = lineNumber;
            this.values = values;
        }

        public int getLineNumber() {
            return lineNumber;
        }

        public List<String> getValues() {
            return values;
        }
    }
}
