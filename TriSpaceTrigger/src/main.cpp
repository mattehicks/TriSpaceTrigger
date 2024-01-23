#include <Arduino.h>

#include <MIDI.h>
MIDI_CREATE_DEFAULT_INSTANCE();

enum Mode
{
  PROGRAMMING,
  MIDI
};
Mode currentMode = PROGRAMMING;

unsigned long startMillis = 0;
const unsigned long programmingDuration = 5000; // Stay in programming mode for 5 seconds

void setup()
{
  if (currentMode == MIDI)
  {
    MIDI.begin(MIDI_CHANNEL_OMNI); // Initialize MIDI in MIDI mode
  }
  // Your other setup code here
}

void loop()
{
  unsigned long currentMillis = millis();

  if (currentMode == PROGRAMMING)
  {
    // Stay in programming mode for the specified duration
    if (currentMillis - startMillis >= programmingDuration)
    {
      // Switch to MIDI mode
      currentMode = MIDI;
      // Initialize MIDI here if needed
    }
  }
  else if (currentMode == MIDI)
  {
    // Your MIDI code here

    // Implement a mechanism to switch back to programming mode if necessary
    // For example, you can check for specific conditions here
    if (/* Your condition to switch back */)
    {
      currentMode = PROGRAMMING;
      // Release MIDI resources if needed
    }
  }
}
