@library
Feature: Borrowing books
  As a reader
  I want to take books home
  So that I can read on the sofa

  Background:
    Given the library has these books:
      | title          | author    | copies |
      | Ficciones      | Borges    | 2      |
      | The Dispossessed | Le Guin | 1      |

  Scenario: Taking the last copy
    Given I am a member
    When I borrow "The Dispossessed"
    Then I should have 1 book at home
    And "The Dispossessed" should be out

  @fines
  Scenario Outline: Bringing a book back late
    Given I borrowed "Ficciones" <days> days ago
    When I bring it back
    Then I should pay <fine> euros

    Examples:
      | days | fine |
      | 14   | 0    |
      | 21   | 3.50 |
