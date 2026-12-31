*** Settings ***
Documentation     Signing in, the right way and the wrong way
Library           SeleniumLibrary
Suite Setup       Open Browser    ${URL}    headlessfirefox
Suite Teardown    Close All Browsers
Test Template     Signing in should fail

*** Variables ***
${URL}            https://shop.example.org/login
${WARNING}        css:.form-error

*** Test Cases ***                USER        PASSWORD
Wrong password                    visitor     wrong
Empty password                    visitor     ${EMPTY}
Unknown user                      nobody      secret

*** Keywords ***
Signing in should fail
    [Arguments]    ${user}    ${password}
    Go To    ${URL}
    Input Text    id:user    ${user}
    Input Password    id:password    ${password}
    Click Button    Sign in
    Wait Until Element Is Visible    ${WARNING}    timeout=5s
    Location Should Contain    /login
