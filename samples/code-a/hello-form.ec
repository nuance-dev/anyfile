import "ecere"

class HelloForm : Window
{
   caption = $"Hello";
   background = formColor;
   borderStyle = sizable;
   hasClose = true;
   clientSize = { 320, 200 };

   Label label { this, position = { 20, 20 }, caption = $"What is your name?" };
   EditBox name { this, position = { 20, 48 }, size = { 200, 22 } };

   Button greet
   {
      this, position = { 20, 88 }, caption = $"Greet", isDefault = true;

      bool NotifyClicked(Button button, int x, int y, Modifiers mods)
      {
         char text[256];
         sprintf(text, "Hello, %s!", name.contents);
         MessageBox { caption = $"Hello", contents = text }.Modal();
         return true;
      }
   };
}

HelloForm form { };
