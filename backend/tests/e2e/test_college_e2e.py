import os
import pytest
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC

BASE_URL = os.getenv("E2E_BASE_URL", "http://localhost:5173")

@pytest.fixture
def driver():
    options = Options()
    options.add_argument("--window-size=1280,900")

    browser = webdriver.Chrome(options=options)
    yield browser
    browser.quit()

def test_homepage_loads(driver):
    driver.get(BASE_URL)
    wait = WebDriverWait(driver, 10)

    assert "Vaivi College Engine" in driver.title
    search_box = wait.until(EC.visibility_of_element_located((By.CSS_SELECTOR, "input.search-input")))
    assert search_box.is_displayed()

def test_invalid_login_shows_error(driver):
    driver.get(BASE_URL)
    wait = WebDriverWait(driver, 10)

    wait.until(EC.element_to_be_clickable((By.CSS_SELECTOR, ".google-signin-btn"))).click()

    wait.until(EC.visibility_of_element_located((By.CSS_SELECTOR, "input[placeholder*='College Code']"))).send_keys("VITS")
    driver.find_element(By.CSS_SELECTOR, "input[type='email']").send_keys("wrong@example.com")
    driver.find_element(By.CSS_SELECTOR, "input[type='password']").send_keys("wrongpass")
    driver.find_element(By.CSS_SELECTOR, "button.auth-submit-btn").click()

    error_box = wait.until(EC.visibility_of_element_located((By.CSS_SELECTOR, ".auth-alert-error")))
    assert len(error_box.text.strip()) > 0
