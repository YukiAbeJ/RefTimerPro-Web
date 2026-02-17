// ===== Constants =====
const COLORS = {
    blue: '#0a84ff',
    red: '#ff453a',
    green: '#32d74b',
    yellow: '#ffd60a',
    orange: '#ff9500',
    purple: '#bf5af2',
    pink: '#ff375f',
    cyan: '#64d2ff',
    mint: '#66d4cf',
    indigo: '#5e5ce6'
};

const PERIODS = {
    NOT_STARTED: 'notStarted',
    FIRST_HALF: 'firstHalf',
    HALF_TIME: 'halfTime',
    SECOND_HALF: 'secondHalf',
    MIDDLE_HALF: 'middleHalf',
    MIDDLE_BREAK: 'middleBreak',
    COOLING_BREAK_FIRST: 'coolingBreakFirst',
    COOLING_BREAK_SECOND: 'coolingBreakSecond',
    COOLING_BREAK_MIDDLE: 'coolingBreakMiddle',
    DRINKING_BREAK_FIRST: 'drinkingBreakFirst',
    DRINKING_BREAK_SECOND: 'drinkingBreakSecond',
    DRINKING_BREAK_MIDDLE: 'drinkingBreakMiddle',
    FULL_TIME: 'fullTime'
};

// ===== Audio Alert System (iOS Safari / PWA compatible) =====
class AudioAlertSystem {
    constructor() {
        this.audioContext = null;
        this.unlocked = false;
        this.keepAliveInterval = null;
        this._setupUserGestureUnlock();
    }

    _createContext() {
        if (this.audioContext) return;
        try {
            const AC = window.AudioContext || window.webkitAudioContext;
            this.audioContext = new AC();
        } catch (e) {
            console.error('AudioContext not supported', e);
        }
    }

    // On every user touch/click: create context, resume, play silent buffer,
    // and start a keepalive loop so iOS doesn't suspend it during setInterval playback.
    _setupUserGestureUnlock() {
        const unlock = () => {
            this._createContext();
            if (!this.audioContext) return;

            // Always try to resume on user gesture (iOS may re-suspend)
            const ctx = this.audioContext;
            if (ctx.state === 'suspended') {
                ctx.resume();
            }

            if (!this.unlocked) {
                // Play silent buffer to fully unlock on iOS
                try {
                    const buf = ctx.createBuffer(1, 1, 22050);
                    const src = ctx.createBufferSource();
                    src.buffer = buf;
                    src.connect(ctx.destination);
                    src.start(0);
                } catch (e) { /* ignore */ }

                // Start keepalive: play inaudible sound every 5s to prevent iOS from suspending
                this._startKeepAlive();
                this.unlocked = true;
                console.log('AudioContext unlocked (state: ' + ctx.state + ')');
            }
        };

        // Run on every touch/click (not once) because iOS can re-suspend
        document.addEventListener('touchstart', unlock, { passive: true });
        document.addEventListener('touchend', unlock, { passive: true });
        document.addEventListener('click', unlock, { passive: true });
    }

    _startKeepAlive() {
        if (this.keepAliveInterval) return;
        this.keepAliveInterval = setInterval(() => {
            if (!this.audioContext) return;
            if (this.audioContext.state === 'suspended') {
                this.audioContext.resume();
            }
            // Play near-silent oscillator to keep context alive
            try {
                const osc = this.audioContext.createOscillator();
                const gain = this.audioContext.createGain();
                gain.gain.setValueAtTime(0.001, this.audioContext.currentTime);
                osc.connect(gain);
                gain.connect(this.audioContext.destination);
                osc.start(this.audioContext.currentTime);
                osc.stop(this.audioContext.currentTime + 0.01);
            } catch (e) { /* ignore */ }
        }, 5000);
    }

    playBeep(frequency, duration, delay = 0) {
        this._createContext();
        if (!this.audioContext) return;

        const ctx = this.audioContext;

        const play = () => {
            // Always try resume before playing
            if (ctx.state === 'suspended') {
                ctx.resume();
            }

            try {
                const oscillator = ctx.createOscillator();
                const gainNode = ctx.createGain();

                oscillator.type = 'square'; // louder than sine on mobile speakers
                oscillator.frequency.setValueAtTime(frequency, ctx.currentTime);

                oscillator.connect(gainNode);
                gainNode.connect(ctx.destination);

                gainNode.gain.setValueAtTime(0.6, ctx.currentTime);
                gainNode.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + duration);

                oscillator.start(ctx.currentTime);
                oscillator.stop(ctx.currentTime + duration);
            } catch (e) {
                console.warn('playBeep error:', e);
            }
        };

        if (delay > 0) {
            setTimeout(play, delay);
        } else {
            play();
        }
    }

    playOneMinuteWarning() {
        this.playBeep(800, 0.15, 0);
        this.playBeep(800, 0.15, 200);
    }

    playTimeUp() {
        this.playBeep(1000, 0.2, 0);
        this.playBeep(1000, 0.2, 250);
        this.playBeep(1000, 0.3, 500);
    }

    playAdditionalTimeUp() {
        this.playBeep(1200, 0.5, 0);
        this.playBeep(1200, 0.5, 600);
    }

    playBreakWarning() {
        this.playBeep(600, 0.2, 0);
        this.playBeep(800, 0.2, 250);
        this.playBeep(1000, 0.3, 500);
    }

    playBreakEnd() {
        this.playBeep(1000, 0.2, 0);
        this.playBeep(700, 0.3, 250);
    }
}

const audioAlert = new AudioAlertSystem();

// ===== State Management =====
class MatchManager {
    constructor() {
        this.state = {
            currentPeriod: PERIODS.NOT_STARTED,
            isRunning: false,
            elapsedTime: 0,
            additionalTime: 0,
            isInAdditionalTime: false,

            // Stoppage time tracking
            isStoppageTimerRunning: false,
            accumulatedStoppageTime: 0, // Total stoppage time accumulated
            currentStoppageStartTime: null,

            // Teams
            homeTeam: {
                name: 'HOME',
                color: COLORS.blue,
                score: 0
            },
            awayTeam: {
                name: 'AWAY',
                color: COLORS.red,
                score: 0
            },

            // Configuration
            config: {
                matchFormat: 'twoHalves', // 'twoHalves' or 'threeHalves'
                halfDuration: 45 * 60,
                halfTimeDuration: 15 * 60,
                breakType: 'none', // 'none' | 'drinking' | 'cooling'
                drinkingBreakDuration: 60, // 1 minute default
                coolingBreakDuration: 300 // 5 minutes default
            },

            // Drinking break state
            isDrinkingBreakActive: false,
            drinkingBreakStartTime: null,
            drinkingBreakElapsed: 0,

            // Break notification state
            halfwayWarningPlayed: false,
            breakNotificationVisible: false,

            // Cooling break: save match state to restore after break
            coolingBreakSavedPeriod: null,
            coolingBreakSavedElapsed: 0,
            coolingBreakSavedStoppageTime: 0,

            // Additional time countdown
            additionalTimeDuration: 0 // AT duration in seconds (from stoppage time)
        };

        // Timer internals
        this.startDate = null;
        this.pausedElapsedTime = 0;
        this.additionalTimeStart = null;
        this.pausedAdditionalTime = 0;
        this.timerInterval = null;
        this.oneMinuteWarningPlayed = false;
        this.drinkingBreakInterval = null;

        this.loadState();
    }

    // ===== Timer Methods =====
    startTimer() {
        if (this.state.isRunning) return;

        this.state.isRunning = true;
        this.startDate = new Date();

        if (this.state.currentPeriod === PERIODS.NOT_STARTED) {
            this.state.currentPeriod = PERIODS.FIRST_HALF;
        }

        this.playHaptic('start');

        this.timerInterval = setInterval(() => this.updateTime(), 100);
        this.saveState();
        this.render();
    }

    stopTimer() {
        if (!this.state.isRunning) return;

        this.state.isRunning = false;
        this.pausedElapsedTime = this.state.elapsedTime;

        if (this.state.isInAdditionalTime) {
            this.pausedAdditionalTime = this.state.additionalTime;
        }

        clearInterval(this.timerInterval);
        this.timerInterval = null;
        this.startDate = null;
        this.additionalTimeStart = null;

        this.playHaptic('stop');
        this.saveState();
        this.render();
    }

    updateTime() {
        if (!this.startDate) return;

        const currentElapsed = this.pausedElapsedTime + (new Date() - this.startDate) / 1000;
        this.state.elapsedTime = currentElapsed;

        // Update additional time
        if (this.state.isInAdditionalTime && this.additionalTimeStart) {
            this.state.additionalTime = this.pausedAdditionalTime +
                (new Date() - this.additionalTimeStart) / 1000;

            // Check if AT countdown finished
            if (this.state.additionalTimeDuration > 0 &&
                this.state.additionalTime >= this.state.additionalTimeDuration) {
                this.state.additionalTime = this.state.additionalTimeDuration;
                this.handlePeriodEnd();
                return;
            }

            // Check AT one minute warning
            if (this.state.additionalTimeDuration > 0) {
                const atRemaining = this.state.additionalTimeDuration - this.state.additionalTime;
                if (!this.oneMinuteWarningPlayed && atRemaining <= 60 && atRemaining > 59) {
                    this.playHaptic('oneMinuteWarning');
                    this.oneMinuteWarningPlayed = true;
                }
            }
        }

        // Check for one minute warning (regular time)
        if (!this.state.isInAdditionalTime) {
            const remaining = this.getRemainingTime();
            if (!this.oneMinuteWarningPlayed && remaining <= 60 && remaining > 59) {
                this.playHaptic('oneMinuteWarning');
                this.oneMinuteWarningPlayed = true;
            }
        }

        // Check for halfway warning (break type != none, play periods only)
        if (this.state.config.breakType !== 'none' && this.shouldShowAdditionalTime()) {
            const halfDuration = this.getCurrentPeriodDuration();
            const halfwayPoint = Math.floor(halfDuration / 2 / 60) * 60; // Round down to nearest minute (e.g. 15min half -> 7min)
            if (!this.state.halfwayWarningPlayed && halfwayPoint > 0 &&
                currentElapsed >= halfwayPoint && currentElapsed < halfwayPoint + 1) {
                this.state.halfwayWarningPlayed = true;
                this.state.breakNotificationVisible = true;
                this.playHaptic('breakWarning');
                this.saveState();
            }
        }

        // Auto-advance if time up
        if (!this.state.isInAdditionalTime && this.state.elapsedTime >= this.getCurrentPeriodDuration()) {
            if (this.shouldShowAdditionalTime() && this.state.accumulatedStoppageTime > 0) {
                // Time's up but there's stoppage time — stop and prompt for AT countdown
                this.state.additionalTimeDuration = Math.ceil(this.state.accumulatedStoppageTime / 60) * 60;
                this.stopTimer();
                this.playHaptic('timeUp');
                this.oneMinuteWarningPlayed = false;
                this.saveState();
                this.render();
                return;
            }
            this.handlePeriodEnd();
        }

        this.render();
    }

    // ===== Stoppage Time Management =====
    toggleStoppageTimer() {
        console.log('toggleStoppageTimer called, isRunning:', this.state.isStoppageTimerRunning);
        if (this.state.isStoppageTimerRunning) {
            // Stop the stoppage timer and accumulate the time
            this.stopStoppageTimer();
        } else {
            // Start the stoppage timer
            this.startStoppageTimer();
        }
    }

    startStoppageTimer() {
        if (this.state.isStoppageTimerRunning) return;

        this.state.isStoppageTimerRunning = true;
        this.state.currentStoppageStartTime = Date.now();

        this.playHaptic('start');
        this.saveState();
        this.render();
    }

    stopStoppageTimer() {
        if (!this.state.isStoppageTimerRunning) return;

        const stoppageDuration = (Date.now() - this.state.currentStoppageStartTime) / 1000;
        this.state.accumulatedStoppageTime += stoppageDuration;
        this.state.isStoppageTimerRunning = false;
        this.state.currentStoppageStartTime = null;

        this.playHaptic('stop');
        this.saveState();
        this.render();
    }

    getCurrentStoppageTime() {
        if (!this.state.isStoppageTimerRunning) {
            return this.state.accumulatedStoppageTime;
        }

        const currentStoppageDuration = (Date.now() - this.state.currentStoppageStartTime) / 1000;
        return this.state.accumulatedStoppageTime + currentStoppageDuration;
    }

    startAdditionalTime() {
        if (this.state.isInAdditionalTime) return;
        if (!this.shouldShowAdditionalTime()) return;

        this.state.isInAdditionalTime = true;
        this.additionalTimeStart = new Date();
        this.pausedAdditionalTime = 0;
        this.state.additionalTime = 0;
        this.oneMinuteWarningPlayed = false;

        // If timer was stopped (after period end), restart it
        if (!this.state.isRunning) {
            this.state.isRunning = true;
            this.startDate = new Date();
            this.timerInterval = setInterval(() => this.updateTime(), 100);
        }

        this.playHaptic('periodChange');
        this.saveState();
        this.render();
    }

    stopAdditionalTime() {
        // End AT early and advance to next period
        this.handlePeriodEnd();
    }

    // ===== Break Methods =====
    startBreak() {
        this.state.breakNotificationVisible = false;
        // Both drinking and cooling breaks use the same flow:
        // Stop match timer -> show break screen with countdown -> resume
        this.startMidHalfBreak();
    }

    startMidHalfBreak() {
        // Save current match state
        this.state.coolingBreakSavedPeriod = this.state.currentPeriod;
        this.state.coolingBreakSavedElapsed = this.state.elapsedTime;
        this.state.coolingBreakSavedStoppageTime = this.state.accumulatedStoppageTime;

        // Stop the match timer and transition to break screen
        this.stopTimer();

        const breakType = this.state.config.breakType;

        // Set period based on break type and current period
        switch (this.state.currentPeriod) {
            case PERIODS.FIRST_HALF:
                this.state.currentPeriod = breakType === 'drinking'
                    ? PERIODS.DRINKING_BREAK_FIRST : PERIODS.COOLING_BREAK_FIRST;
                break;
            case PERIODS.MIDDLE_HALF:
                this.state.currentPeriod = breakType === 'drinking'
                    ? PERIODS.DRINKING_BREAK_MIDDLE : PERIODS.COOLING_BREAK_MIDDLE;
                break;
            case PERIODS.SECOND_HALF:
                this.state.currentPeriod = breakType === 'drinking'
                    ? PERIODS.DRINKING_BREAK_SECOND : PERIODS.COOLING_BREAK_SECOND;
                break;
        }
        // Reset timer for break countdown
        this.state.elapsedTime = 0;
        this.pausedElapsedTime = 0;
        this.oneMinuteWarningPlayed = false;
        this.saveState();
        this.render();
    }

    dismissBreakNotification() {
        this.state.breakNotificationVisible = false;
        this.saveState();
        this.render();
    }

    restoreAfterCoolingBreak() {
        // Restore match timer state from before cooling break
        this.state.elapsedTime = this.state.coolingBreakSavedElapsed;
        this.pausedElapsedTime = this.state.coolingBreakSavedElapsed;
        this.state.accumulatedStoppageTime = this.state.coolingBreakSavedStoppageTime;
        this.state.coolingBreakSavedPeriod = null;
        this.state.coolingBreakSavedElapsed = 0;
        this.state.coolingBreakSavedStoppageTime = 0;
        this.oneMinuteWarningPlayed = false;
        this.saveState();
        this.render();
    }

    handlePeriodEnd() {
        this.stopTimer();

        // Different alert for additional time ending
        if (this.state.isInAdditionalTime) {
            this.playHaptic('additionalTimeUp');
            this.state.isInAdditionalTime = false;
        } else {
            this.playHaptic('timeUp');
        }

        this.oneMinuteWarningPlayed = false;

        // Advance to next period based on match format
        const isThreeHalves = this.state.config.matchFormat === 'threeHalves';

        switch (this.state.currentPeriod) {
            case PERIODS.FIRST_HALF:
                this.state.currentPeriod = PERIODS.HALF_TIME;
                break;
            case PERIODS.COOLING_BREAK_FIRST:
            case PERIODS.DRINKING_BREAK_FIRST:
                this.state.currentPeriod = this.state.coolingBreakSavedPeriod || PERIODS.FIRST_HALF;
                this.restoreAfterCoolingBreak();
                return; // Skip resetPeriodTime below
            case PERIODS.HALF_TIME:
                this.state.currentPeriod = isThreeHalves ? PERIODS.MIDDLE_HALF : PERIODS.SECOND_HALF;
                break;
            case PERIODS.MIDDLE_HALF:
                this.state.currentPeriod = PERIODS.MIDDLE_BREAK;
                break;
            case PERIODS.COOLING_BREAK_MIDDLE:
            case PERIODS.DRINKING_BREAK_MIDDLE:
                this.state.currentPeriod = this.state.coolingBreakSavedPeriod || PERIODS.MIDDLE_HALF;
                this.restoreAfterCoolingBreak();
                return;
            case PERIODS.MIDDLE_BREAK:
                this.state.currentPeriod = PERIODS.SECOND_HALF;
                break;
            case PERIODS.SECOND_HALF:
                this.state.currentPeriod = PERIODS.FULL_TIME;
                break;
            case PERIODS.COOLING_BREAK_SECOND:
            case PERIODS.DRINKING_BREAK_SECOND:
                this.state.currentPeriod = this.state.coolingBreakSavedPeriod || PERIODS.SECOND_HALF;
                this.restoreAfterCoolingBreak();
                return;
        }

        this.resetPeriodTime();
        this.saveState();
        this.render();
    }

    advancePeriod() {
        this.handlePeriodEnd();
    }

    resetPeriodTime() {
        this.state.elapsedTime = 0;
        this.pausedElapsedTime = 0;
        this.state.additionalTime = 0;
        this.pausedAdditionalTime = 0;
        this.state.isInAdditionalTime = false;
        this.state.additionalTimeDuration = 0;
        this.oneMinuteWarningPlayed = false;

        // Reset stoppage time for new period
        this.state.accumulatedStoppageTime = 0;
        this.state.isStoppageTimerRunning = false;
        this.state.currentStoppageStartTime = null;

        // Reset break state for new period
        this.state.halfwayWarningPlayed = false;
        this.state.breakNotificationVisible = false;
        this.state.isDrinkingBreakActive = false;
        this.state.drinkingBreakStartTime = null;
        this.state.drinkingBreakElapsed = 0;
    }

    // ===== Score Methods =====
    addGoal(isHome) {
        if (isHome) {
            this.state.homeTeam.score++;
        } else {
            this.state.awayTeam.score++;
        }
        this.playHaptic('goal');
        this.saveState();
        this.render();
    }

    removeGoal(isHome) {
        if (isHome) {
            this.state.homeTeam.score = Math.max(0, this.state.homeTeam.score - 1);
        } else {
            this.state.awayTeam.score = Math.max(0, this.state.awayTeam.score - 1);
        }
        this.saveState();
        this.render();
    }

    // ===== Match Control =====
    resetMatch() {
        this.stopTimer();
        this.state.currentPeriod = PERIODS.NOT_STARTED;
        this.resetPeriodTime();
        this.state.homeTeam.score = 0;
        this.state.awayTeam.score = 0;
        this.saveState();
        this.render();
    }

    // ===== Getters =====
    getCurrentPeriodDuration() {
        switch (this.state.currentPeriod) {
            case PERIODS.FIRST_HALF:
            case PERIODS.SECOND_HALF:
            case PERIODS.MIDDLE_HALF:
                return this.state.config.halfDuration;
            case PERIODS.HALF_TIME:
            case PERIODS.MIDDLE_BREAK:
                return this.state.config.halfTimeDuration;
            case PERIODS.COOLING_BREAK_FIRST:
            case PERIODS.COOLING_BREAK_SECOND:
            case PERIODS.COOLING_BREAK_MIDDLE:
                return this.state.config.coolingBreakDuration;
            case PERIODS.DRINKING_BREAK_FIRST:
            case PERIODS.DRINKING_BREAK_SECOND:
            case PERIODS.DRINKING_BREAK_MIDDLE:
                return this.state.config.drinkingBreakDuration;
            default:
                return 0;
        }
    }

    getRemainingTime() {
        return Math.max(0, this.getCurrentPeriodDuration() - this.state.elapsedTime);
    }

    getProgress() {
        const duration = this.getCurrentPeriodDuration();
        return duration > 0 ? Math.min(1, this.state.elapsedTime / duration) : 0;
    }

    shouldShowAdditionalTime() {
        return [PERIODS.FIRST_HALF, PERIODS.SECOND_HALF, PERIODS.MIDDLE_HALF].includes(this.state.currentPeriod);
    }

    getPeriodName() {
        const names = {
            [PERIODS.NOT_STARTED]: 'NOT STARTED',
            [PERIODS.FIRST_HALF]: 'FIRST HALF',
            [PERIODS.HALF_TIME]: 'FIRST BREAK',
            [PERIODS.MIDDLE_HALF]: 'MIDDLE HALF',
            [PERIODS.MIDDLE_BREAK]: 'SECOND BREAK',
            [PERIODS.SECOND_HALF]: this.state.config.matchFormat === 'threeHalves' ? 'THIRD HALF' : 'SECOND HALF',
            [PERIODS.COOLING_BREAK_FIRST]: 'COOLING BREAK',
            [PERIODS.COOLING_BREAK_MIDDLE]: 'COOLING BREAK',
            [PERIODS.COOLING_BREAK_SECOND]: 'COOLING BREAK',
            [PERIODS.DRINKING_BREAK_FIRST]: 'DRINKING BREAK',
            [PERIODS.DRINKING_BREAK_MIDDLE]: 'DRINKING BREAK',
            [PERIODS.DRINKING_BREAK_SECOND]: 'DRINKING BREAK',
            [PERIODS.FULL_TIME]: 'FULL TIME'
        };
        return names[this.state.currentPeriod] || '';
    }

    getAccentColor() {
        switch (this.state.currentPeriod) {
            case PERIODS.FIRST_HALF:
            case PERIODS.COOLING_BREAK_FIRST:
            case PERIODS.DRINKING_BREAK_FIRST:
                return this.state.homeTeam.color;
            case PERIODS.MIDDLE_HALF:
            case PERIODS.COOLING_BREAK_MIDDLE:
            case PERIODS.DRINKING_BREAK_MIDDLE:
                return COLORS.purple;
            case PERIODS.SECOND_HALF:
            case PERIODS.COOLING_BREAK_SECOND:
            case PERIODS.DRINKING_BREAK_SECOND:
                return this.state.awayTeam.color;
            case PERIODS.HALF_TIME:
            case PERIODS.MIDDLE_BREAK:
                return COLORS.orange;
            default:
                return COLORS.green;
        }
    }

    // ===== Haptic Feedback with Audio + Visual Flash =====
    playHaptic(type) {
        // Vibration (not supported on iOS Safari)
        if (navigator.vibrate) {
            switch (type) {
                case 'start':
                case 'stop':
                    navigator.vibrate(50);
                    break;
                case 'oneMinuteWarning':
                    navigator.vibrate([200, 100, 200]);
                    break;
                case 'timeUp':
                    navigator.vibrate([300, 150, 300, 150, 300]);
                    break;
                case 'additionalTimeUp':
                    navigator.vibrate([400, 200, 400]);
                    break;
                case 'goal':
                    navigator.vibrate([50, 50, 100]);
                    break;
                case 'periodChange':
                    navigator.vibrate([100, 50, 100]);
                    break;
                case 'breakWarning':
                    navigator.vibrate([300, 100, 300, 100, 300]);
                    break;
                case 'breakEnd':
                    navigator.vibrate([200, 100, 200]);
                    break;
            }
        }

        // Audio Alerts
        switch (type) {
            case 'oneMinuteWarning':
                audioAlert.playOneMinuteWarning();
                break;
            case 'timeUp':
                audioAlert.playTimeUp();
                break;
            case 'additionalTimeUp':
                audioAlert.playAdditionalTimeUp();
                break;
            case 'breakWarning':
                audioAlert.playBreakWarning();
                break;
            case 'breakEnd':
                audioAlert.playBreakEnd();
                break;
        }

        // Screen flash (visual feedback, especially for iOS where vibrate is unsupported)
        this.triggerScreenFlash(type);
    }

    triggerScreenFlash(type) {
        const flashEl = document.getElementById('screenFlash');
        if (!flashEl) return;

        let flashClass = null;
        switch (type) {
            case 'oneMinuteWarning':
                flashClass = 'flash-warning';
                break;
            case 'timeUp':
                flashClass = 'flash-timeup';
                break;
            case 'additionalTimeUp':
                flashClass = 'flash-danger';
                break;
            case 'goal':
                flashClass = 'flash-success';
                break;
            case 'breakWarning':
                flashClass = 'flash-break';
                break;
            case 'breakEnd':
                flashClass = 'flash-info';
                break;
        }

        if (!flashClass) return;

        // Remove any existing flash class and restart animation
        flashEl.className = 'screen-flash';
        // Force reflow to restart animation
        void flashEl.offsetWidth;
        flashEl.classList.add(flashClass);

        // Clean up after animation
        flashEl.addEventListener('animationend', () => {
            flashEl.className = 'screen-flash';
        }, { once: true });
    }

    // ===== Storage =====
    saveState() {
        try {
            localStorage.setItem('refTimerState', JSON.stringify(this.state));
        } catch (e) {
            console.error('Failed to save state:', e);
        }
    }

    loadState() {
        try {
            const saved = localStorage.getItem('refTimerState');
            if (saved) {
                const parsed = JSON.parse(saved);
                // Only load non-running state
                parsed.isRunning = false;
                // Migrate old hasWaterBreak config
                if (parsed.config && parsed.config.hasWaterBreak !== undefined && parsed.config.breakType === undefined) {
                    parsed.config.breakType = 'none';
                    parsed.config.drinkingBreakDuration = 60;
                    parsed.config.coolingBreakDuration = 300;
                    delete parsed.config.hasWaterBreak;
                    delete parsed.config.waterBreakTime;
                }
                // Ensure new state fields exist
                if (parsed.halfwayWarningPlayed === undefined) parsed.halfwayWarningPlayed = false;
                if (parsed.breakNotificationVisible === undefined) parsed.breakNotificationVisible = false;
                if (parsed.isDrinkingBreakActive === undefined) parsed.isDrinkingBreakActive = false;
                this.state = parsed;
            }
        } catch (e) {
            console.error('Failed to load state:', e);
        }
    }

    // ===== Rendering =====
    render() {
        UI.render(this.state, this);
    }
}

// ===== UI Controller =====
const UI = {
    elements: {},

    init() {
        this.cacheElements();
        this.attachEventListeners();
    },

    cacheElements() {
        // Screens
        this.elements.preMatch = document.getElementById('preMatch');
        this.elements.activeMatch = document.getElementById('activeMatch');
        this.elements.breakScreen = document.getElementById('breakScreen');
        this.elements.fullTimeScreen = document.getElementById('fullTimeScreen');
        this.elements.settingsModal = document.getElementById('settingsModal');

        // Pre-Match
        this.elements.homeColorPreview = document.getElementById('homeColorPreview');
        this.elements.awayColorPreview = document.getElementById('awayColorPreview');
        this.elements.homeNamePreview = document.getElementById('homeNamePreview');
        this.elements.awayNamePreview = document.getElementById('awayNamePreview');
        this.elements.matchDurationInfo = document.getElementById('matchDurationInfo');

        // Active Match
        this.elements.periodName = document.getElementById('periodName');
        this.elements.homeAbbr = document.getElementById('homeAbbr');
        this.elements.awayAbbr = document.getElementById('awayAbbr');
        this.elements.homeScore = document.getElementById('homeScore');
        this.elements.awayScore = document.getElementById('awayScore');
        this.elements.homeScoreDisplay = document.getElementById('homeScoreDisplay');
        this.elements.awayScoreDisplay = document.getElementById('awayScoreDisplay');
        this.elements.timeDisplay = document.getElementById('timeDisplay');
        this.elements.additionalTime = document.getElementById('additionalTime');
        this.elements.atPrompt = document.getElementById('atPrompt');
        this.elements.remainingTime = document.getElementById('remainingTime');
        this.elements.progressCircle = document.getElementById('progressCircle');
        this.elements.playPauseIcon = document.getElementById('playPauseIcon');
        this.elements.stopATBtn = document.getElementById('stopATBtn');
        this.elements.stoppageTimeDisplay = document.getElementById('stoppageTimeDisplay');
        this.elements.stoppageTimeValue = document.getElementById('stoppageTimeValue');
        this.elements.stoppageControl = document.getElementById('stoppageControl');
        this.elements.stoppageButton = document.getElementById('stoppageButton');
        this.elements.stoppageBtnText = document.getElementById('stoppageBtnText');
        this.elements.stoppageButtonInline = document.getElementById('stoppageButtonInline');

        // Break Screen
        this.elements.breakIcon = document.getElementById('breakIcon');
        this.elements.breakTitle = document.getElementById('breakTitle');
        this.elements.breakTimeDisplay = document.getElementById('breakTimeDisplay');
        this.elements.breakRemainingInfo = document.getElementById('breakRemainingInfo');
        this.elements.breakProgressBar = document.getElementById('breakProgressBar');
        this.elements.breakHomeName = document.getElementById('breakHomeName');
        this.elements.breakAwayName = document.getElementById('breakAwayName');
        this.elements.breakHomeScore = document.getElementById('breakHomeScore');
        this.elements.breakAwayScore = document.getElementById('breakAwayScore');
        this.elements.breakPlayPauseIcon = document.getElementById('breakPlayPauseIcon');

        // Full Time
        this.elements.homeColorFinal = document.getElementById('homeColorFinal');
        this.elements.awayColorFinal = document.getElementById('awayColorFinal');
        this.elements.homeNameFinal = document.getElementById('homeNameFinal');
        this.elements.awayNameFinal = document.getElementById('awayNameFinal');
        this.elements.homeScoreFinal = document.getElementById('homeScoreFinal');
        this.elements.awayScoreFinal = document.getElementById('awayScoreFinal');
        this.elements.resultText = document.getElementById('resultText');

        // Break notification & drinking overlay
        this.elements.breakNotification = document.getElementById('breakNotification');
        this.elements.breakNotificationText = document.getElementById('breakNotificationText');
        this.elements.startBreakBtn = document.getElementById('startBreakBtn');
        this.elements.drinkingBreakOverlay = document.getElementById('drinkingBreakOverlay');
        this.elements.drinkingBreakTimer = document.getElementById('drinkingBreakTimer');
        this.elements.drinkingBreakProgressBar = document.getElementById('drinkingBreakProgressBar');

        // Settings
        this.elements.homeNameInput = document.getElementById('homeNameInput');
        this.elements.awayNameInput = document.getElementById('awayNameInput');
        this.elements.homeColorPicker = document.getElementById('homeColorPicker');
        this.elements.awayColorPicker = document.getElementById('awayColorPicker');
        this.elements.matchFormatSelect = document.getElementById('matchFormatSelect');
        this.elements.halfDurationInput = document.getElementById('halfDurationInput');
        this.elements.halfTimeInput = document.getElementById('halfTimeInput');
        this.elements.breakTypeSelect = document.getElementById('breakTypeSelect');
        this.elements.drinkingDurationItem = document.getElementById('drinkingDurationItem');
        this.elements.drinkingDurationSelect = document.getElementById('drinkingDurationSelect');
        this.elements.coolingDurationItem = document.getElementById('coolingDurationItem');
        this.elements.coolingDurationSelect = document.getElementById('coolingDurationSelect');

        // Clock hands
        this.elements.minuteHand = document.getElementById('minuteHand');
        this.elements.secondHand = document.getElementById('secondHand');

        // Analog clock (for click events)
        this.elements.analogClock = document.querySelector('.analog-clock');
        console.log('Analog clock element:', this.elements.analogClock);
    },

    attachEventListeners() {
        // Pre-Match buttons
        document.getElementById('startMatchBtn').addEventListener('click', () => {
            manager.startTimer();
        });

        document.getElementById('settingsBtn').addEventListener('click', () => {
            this.openSettings();
        });

        document.getElementById('settingsInMatchBtn').addEventListener('click', () => {
            this.openSettings();
        });

        // Active Match controls
        document.getElementById('playPauseBtn').addEventListener('click', () => {
            if (manager.state.isRunning) {
                manager.stopTimer();
            } else {
                manager.startTimer();
            }
        });

        document.getElementById('nextPeriodBtn').addEventListener('click', () => {
            manager.advancePeriod();
        });

        document.getElementById('stopATBtn').addEventListener('click', () => {
            manager.stopAdditionalTime();
        });

        this.elements.atPrompt.addEventListener('click', () => {
            manager.startAdditionalTime();
        });

        // Stoppage button
        if (this.elements.stoppageButton) {
            this.elements.stoppageButton.addEventListener('click', (e) => {
                e.stopPropagation();
                manager.toggleStoppageTimer();
            });
        }

        // Inline stoppage button (Apple Watch)
        if (this.elements.stoppageButtonInline) {
            this.elements.stoppageButtonInline.addEventListener('click', (e) => {
                e.stopPropagation();
                manager.toggleStoppageTimer();
            });
        }

        // Make analog clock clickable for stoppage tracking
        if (this.elements.analogClock) {
            this.elements.analogClock.addEventListener('click', (e) => {
                console.log('Clock clicked!');
                e.stopPropagation();
                // Only allow stoppage tracking during active play periods
                if (manager.shouldShowAdditionalTime() && !manager.state.isInAdditionalTime) {
                    manager.toggleStoppageTimer();
                    console.log('Stoppage timer toggled via clock');
                } else {
                    console.log('Cannot track stoppage:', {
                        shouldShow: manager.shouldShowAdditionalTime(),
                        isInAT: manager.state.isInAdditionalTime
                    });
                }
            });
            console.log('Analog clock click listener attached');
        } else {
            console.error('Analog clock element not found');
        }

        // Score taps
        this.elements.homeScoreDisplay.addEventListener('click', () => {
            manager.addGoal(true);
        });

        this.elements.awayScoreDisplay.addEventListener('click', () => {
            manager.addGoal(false);
        });

        // Score long press (for removal)
        let homeTimeout, awayTimeout;

        this.elements.homeScoreDisplay.addEventListener('touchstart', (e) => {
            homeTimeout = setTimeout(() => {
                manager.removeGoal(true);
            }, 500);
        });

        this.elements.homeScoreDisplay.addEventListener('touchend', () => {
            clearTimeout(homeTimeout);
        });

        this.elements.awayScoreDisplay.addEventListener('touchstart', (e) => {
            awayTimeout = setTimeout(() => {
                manager.removeGoal(false);
            }, 500);
        });

        this.elements.awayScoreDisplay.addEventListener('touchend', () => {
            clearTimeout(awayTimeout);
        });

        // Break controls
        document.getElementById('breakPlayPauseBtn').addEventListener('click', () => {
            if (manager.state.isRunning) {
                manager.stopTimer();
            } else {
                manager.startTimer();
            }
        });

        document.getElementById('breakNextPeriodBtn').addEventListener('click', () => {
            manager.advancePeriod();
        });

        // Full Time
        document.getElementById('newMatchBtn').addEventListener('click', () => {
            manager.resetMatch();
        });

        // Settings
        document.getElementById('closeSettingsBtn').addEventListener('click', () => {
            this.closeSettings();
        });

        document.getElementById('resetMatchBtn').addEventListener('click', () => {
            if (confirm('Reset match? This will clear all scores and time.')) {
                manager.resetMatch();
                this.closeSettings();
            }
        });

        // Settings inputs
        this.elements.homeNameInput.addEventListener('input', (e) => {
            manager.state.homeTeam.name = e.target.value.toUpperCase();
            manager.saveState();
            manager.render();
        });

        this.elements.awayNameInput.addEventListener('input', (e) => {
            manager.state.awayTeam.name = e.target.value.toUpperCase();
            manager.saveState();
            manager.render();
        });

        this.elements.matchFormatSelect.addEventListener('change', (e) => {
            manager.state.config.matchFormat = e.target.value;
            manager.saveState();
            manager.render();
        });

        this.elements.halfDurationInput.addEventListener('input', (e) => {
            let value = parseInt(e.target.value);
            if (value < 1) value = 1;
            if (value > 45) value = 45;
            e.target.value = value;
            manager.state.config.halfDuration = value * 60;
            manager.saveState();
            manager.render();
        });

        this.elements.halfTimeInput.addEventListener('input', (e) => {
            let value = parseInt(e.target.value);
            if (value < 1) value = 1;
            if (value > 20) value = 20;
            e.target.value = value;
            manager.state.config.halfTimeDuration = value * 60;
            manager.saveState();
            manager.render();
        });

        this.elements.breakTypeSelect.addEventListener('change', (e) => {
            manager.state.config.breakType = e.target.value;
            this.updateBreakDurationVisibility();
            manager.saveState();
            manager.render();
        });

        this.elements.drinkingDurationSelect.addEventListener('change', (e) => {
            manager.state.config.drinkingBreakDuration = parseInt(e.target.value) * 60;
            manager.saveState();
        });

        this.elements.coolingDurationSelect.addEventListener('change', (e) => {
            manager.state.config.coolingBreakDuration = parseInt(e.target.value) * 60;
            manager.saveState();
        });

        // Break notification start button
        this.elements.startBreakBtn.addEventListener('click', () => {
            manager.startBreak();
        });

        // Color pickers
        this.createColorPicker(this.elements.homeColorPicker, true);
        this.createColorPicker(this.elements.awayColorPicker, false);
    },

    createColorPicker(container, isHome) {
        Object.entries(COLORS).forEach(([name, color]) => {
            const option = document.createElement('div');
            option.className = 'color-option';
            option.style.backgroundColor = color;
            option.addEventListener('click', () => {
                if (isHome) {
                    manager.state.homeTeam.color = color;
                } else {
                    manager.state.awayTeam.color = color;
                }
                manager.saveState();
                manager.render();
            });
            container.appendChild(option);
        });
    },

    updateBreakDurationVisibility() {
        const breakType = this.elements.breakTypeSelect.value;
        this.elements.drinkingDurationItem.style.display = breakType === 'drinking' ? 'block' : 'none';
        this.elements.coolingDurationItem.style.display = breakType === 'cooling' ? 'block' : 'none';
    },

    openSettings() {
        this.elements.settingsModal.classList.add('active');
        this.updateSettingsForm();
    },

    closeSettings() {
        this.elements.settingsModal.classList.remove('active');
    },

    updateSettingsForm() {
        this.elements.homeNameInput.value = manager.state.homeTeam.name;
        this.elements.awayNameInput.value = manager.state.awayTeam.name;
        this.elements.matchFormatSelect.value = manager.state.config.matchFormat || 'twoHalves';
        this.elements.halfDurationInput.value = manager.state.config.halfDuration / 60;
        this.elements.halfTimeInput.value = manager.state.config.halfTimeDuration / 60;
        this.elements.breakTypeSelect.value = manager.state.config.breakType || 'none';
        this.elements.drinkingDurationSelect.value = (manager.state.config.drinkingBreakDuration || 60) / 60;
        this.elements.coolingDurationSelect.value = (manager.state.config.coolingBreakDuration || 300) / 60;
        this.updateBreakDurationVisibility();

        // Update color picker selections
        const homeOptions = this.elements.homeColorPicker.querySelectorAll('.color-option');
        const awayOptions = this.elements.awayColorPicker.querySelectorAll('.color-option');

        homeOptions.forEach(opt => {
            opt.classList.toggle('selected', opt.style.backgroundColor === manager.state.homeTeam.color);
        });

        awayOptions.forEach(opt => {
            opt.classList.toggle('selected', opt.style.backgroundColor === manager.state.awayTeam.color);
        });
    },

    render(state, manager) {
        // Show appropriate screen
        this.showScreen(state.currentPeriod);

        // Update all screens
        this.updatePreMatch(state);
        this.updateActiveMatch(state, manager);
        this.updateBreakScreen(state, manager);
        this.updateFullTimeScreen(state);
    },

    showScreen(period) {
        this.elements.preMatch.classList.remove('active');
        this.elements.activeMatch.classList.remove('active');
        this.elements.breakScreen.classList.remove('active');
        this.elements.fullTimeScreen.classList.remove('active');

        if (period === PERIODS.NOT_STARTED) {
            this.elements.preMatch.classList.add('active');
        } else if (period === PERIODS.FULL_TIME) {
            this.elements.fullTimeScreen.classList.add('active');
        } else if ([PERIODS.HALF_TIME, PERIODS.MIDDLE_BREAK, PERIODS.COOLING_BREAK_FIRST, PERIODS.COOLING_BREAK_SECOND, PERIODS.COOLING_BREAK_MIDDLE, PERIODS.DRINKING_BREAK_FIRST, PERIODS.DRINKING_BREAK_SECOND, PERIODS.DRINKING_BREAK_MIDDLE].includes(period)) {
            this.elements.breakScreen.classList.add('active');
        } else {
            this.elements.activeMatch.classList.add('active');
        }
    },

    updatePreMatch(state) {
        this.elements.homeColorPreview.style.backgroundColor = state.homeTeam.color;
        this.elements.awayColorPreview.style.backgroundColor = state.awayTeam.color;
        this.elements.homeNamePreview.textContent = state.homeTeam.name;
        this.elements.awayNamePreview.textContent = state.awayTeam.name;
        const periods = state.config.matchFormat === 'threeHalves' ? 3 : 2;
        this.elements.matchDurationInfo.textContent = `${state.config.halfDuration / 60}' × ${periods}`;
    },

    updateActiveMatch(state, manager) {
        // Period and scores
        this.elements.periodName.textContent = manager.getPeriodName();
        this.elements.homeAbbr.textContent = state.homeTeam.name.substring(0, 3);
        this.elements.awayAbbr.textContent = state.awayTeam.name.substring(0, 3);
        this.elements.homeAbbr.style.color = state.homeTeam.color;
        this.elements.awayAbbr.style.color = state.awayTeam.color;
        this.elements.homeScore.textContent = state.homeTeam.score;
        this.elements.awayScore.textContent = state.awayTeam.score;

        // Timer
        this.elements.timeDisplay.textContent = this.formatTime(state.elapsedTime);

        // Update analog clock hands
        this.updateClockHands(state.elapsedTime);

        // Stoppage time tracking
        if (manager.shouldShowAdditionalTime() && !state.isInAdditionalTime) {
            const currentStoppageTime = manager.getCurrentStoppageTime();

            // Show stoppage control button
            this.elements.stoppageControl.style.display = 'block';
            if (this.elements.stoppageButtonInline) {
                this.elements.stoppageButtonInline.style.display = 'flex';
            }

            // Update analog clock class
            const analogClock = document.querySelector('.analog-clock');
            if (state.isStoppageTimerRunning) {
                // Currently tracking stoppage
                this.elements.stoppageTimeDisplay.style.display = 'inline-block';
                this.elements.stoppageTimeDisplay.className = 'stoppage-time-display running';
                this.elements.stoppageTimeValue.textContent = this.formatTime(currentStoppageTime);
                this.elements.stoppageButton.className = 'stoppage-button active';
                this.elements.stoppageBtnText.textContent = 'STOP TRACKING';
                if (this.elements.stoppageButtonInline) {
                    this.elements.stoppageButtonInline.className = 'stoppage-button stoppage-button-inline active';
                }
                if (analogClock) analogClock.classList.add('stoppage-active');
            } else if (currentStoppageTime > 0) {
                // Has accumulated stoppage time
                this.elements.stoppageTimeDisplay.style.display = 'inline-block';
                this.elements.stoppageTimeDisplay.className = 'stoppage-time-display accumulated';
                this.elements.stoppageTimeValue.textContent = this.formatTime(currentStoppageTime);
                this.elements.stoppageButton.className = 'stoppage-button';
                this.elements.stoppageBtnText.textContent = 'TRACK STOPPAGE';
                if (this.elements.stoppageButtonInline) {
                    this.elements.stoppageButtonInline.className = 'stoppage-button stoppage-button-inline';
                }
                if (analogClock) analogClock.classList.remove('stoppage-active');
            } else {
                // No stoppage time yet
                this.elements.stoppageTimeDisplay.style.display = 'none';
                this.elements.stoppageButton.className = 'stoppage-button';
                this.elements.stoppageBtnText.textContent = 'TRACK STOPPAGE';
                if (this.elements.stoppageButtonInline) {
                    this.elements.stoppageButtonInline.className = 'stoppage-button stoppage-button-inline';
                }
                if (analogClock) analogClock.classList.remove('stoppage-active');
            }
        } else {
            this.elements.stoppageTimeDisplay.style.display = 'none';
            this.elements.stoppageControl.style.display = 'none';
            if (this.elements.stoppageButtonInline) {
                this.elements.stoppageButtonInline.style.display = 'none';
            }
            const analogClock = document.querySelector('.analog-clock');
            if (analogClock) analogClock.classList.remove('stoppage-active');
        }

        // Additional time
        if (manager.shouldShowAdditionalTime()) {
            if (state.isInAdditionalTime) {
                this.elements.additionalTime.style.display = 'block';
                // Show countdown if AT duration is set
                if (state.additionalTimeDuration > 0) {
                    const atRemaining = Math.max(0, state.additionalTimeDuration - state.additionalTime);
                    this.elements.additionalTime.textContent = '+' + this.formatTime(atRemaining);
                } else {
                    this.elements.additionalTime.textContent = '+' + this.formatTime(state.additionalTime);
                }
                this.elements.atPrompt.style.display = 'none';
                this.elements.stopATBtn.style.display = 'flex';
            } else if (state.additionalTimeDuration > 0) {
                // Period ended, AT duration set, waiting for user to start AT
                const atMins = Math.ceil(state.additionalTimeDuration / 60);
                this.elements.additionalTime.style.display = 'none';
                this.elements.atPrompt.style.display = 'block';
                this.elements.atPrompt.textContent = `TAP FOR +${atMins} MIN`;
                this.elements.stopATBtn.style.display = 'none';
            } else {
                this.elements.additionalTime.style.display = 'none';
                this.elements.atPrompt.style.display = 'block';
                this.elements.atPrompt.textContent = 'TAP FOR +TIME';
                this.elements.stopATBtn.style.display = 'none';
            }
        } else {
            this.elements.additionalTime.style.display = 'none';
            this.elements.atPrompt.style.display = 'none';
            this.elements.stopATBtn.style.display = 'none';
        }

        // Progress ring
        const progress = manager.getProgress();
        const circumference = 2 * Math.PI * 90;
        const offset = circumference * (1 - progress);
        this.elements.progressCircle.style.strokeDashoffset = offset;

        const accentColor = manager.getAccentColor();

        // Update progress ring color
        this.elements.progressCircle.style.stroke = accentColor;

        // Update minute hand color (always white for visibility, except during stoppage)
        if (this.elements.minuteHand) {
            if (state.isStoppageTimerRunning) {
                this.elements.minuteHand.style.stroke = '#ff9500'; // Orange during stoppage
            } else {
                this.elements.minuteHand.style.stroke = '#ffffff'; // White normally
            }
        }

        // Update center dot color
        const centerDot = document.querySelector('.center-dot');
        if (centerDot) {
            centerDot.style.fill = accentColor;
        }

        // Play/Pause button
        this.elements.playPauseIcon.textContent = state.isRunning ? '⏸' : '▶';

        // Break notification banner
        if (state.breakNotificationVisible) {
            this.elements.breakNotification.style.display = 'flex';
            const breakLabel = state.config.breakType === 'drinking' ? '💧 DRINKING BREAK' : '❄️ COOLING BREAK';
            this.elements.breakNotificationText.textContent = breakLabel;
        } else {
            this.elements.breakNotification.style.display = 'none';
        }

        // Drinking break overlay
        if (state.isDrinkingBreakActive) {
            this.elements.drinkingBreakOverlay.style.display = 'flex';
            const drinkingRemaining = Math.max(0, state.config.drinkingBreakDuration - state.drinkingBreakElapsed);
            this.elements.drinkingBreakTimer.textContent = this.formatTime(drinkingRemaining);
            const progress = (state.drinkingBreakElapsed / state.config.drinkingBreakDuration) * 100;
            this.elements.drinkingBreakProgressBar.style.width = `${Math.min(100, progress)}%`;
        } else {
            this.elements.drinkingBreakOverlay.style.display = 'none';
        }
    },

    updateBreakScreen(state, manager) {
        this.elements.breakTitle.textContent = manager.getPeriodName();
        this.elements.breakTimeDisplay.textContent = this.formatTime(state.elapsedTime);
        this.elements.breakRemainingInfo.textContent =
            `Remaining: ${this.formatTime(manager.getRemainingTime())}`;

        const progress = manager.getProgress() * 100;
        this.elements.breakProgressBar.style.width = `${progress}%`;

        this.elements.breakHomeName.textContent = state.homeTeam.name;
        this.elements.breakAwayName.textContent = state.awayTeam.name;
        this.elements.breakHomeScore.textContent = state.homeTeam.score;
        this.elements.breakAwayScore.textContent = state.awayTeam.score;

        this.elements.breakPlayPauseIcon.textContent = state.isRunning ? '⏸' : '▶';

        // Break icon
        const icons = {
            [PERIODS.HALF_TIME]: '☕',
            [PERIODS.MIDDLE_BREAK]: '☕',
            [PERIODS.COOLING_BREAK_FIRST]: '❄️',
            [PERIODS.COOLING_BREAK_SECOND]: '❄️',
            [PERIODS.COOLING_BREAK_MIDDLE]: '❄️',
            [PERIODS.DRINKING_BREAK_FIRST]: '💧',
            [PERIODS.DRINKING_BREAK_SECOND]: '💧',
            [PERIODS.DRINKING_BREAK_MIDDLE]: '💧'
        };
        this.elements.breakIcon.textContent = icons[state.currentPeriod] || '⏸';
    },

    updateFullTimeScreen(state) {
        this.elements.homeColorFinal.style.backgroundColor = state.homeTeam.color;
        this.elements.awayColorFinal.style.backgroundColor = state.awayTeam.color;
        this.elements.homeNameFinal.textContent = state.homeTeam.name;
        this.elements.awayNameFinal.textContent = state.awayTeam.name;
        this.elements.homeScoreFinal.textContent = state.homeTeam.score;
        this.elements.awayScoreFinal.textContent = state.awayTeam.score;

        // Winner
        if (state.homeTeam.score > state.awayTeam.score) {
            this.elements.resultText.textContent = `${state.homeTeam.name} WINS`;
            this.elements.resultText.style.color = state.homeTeam.color;
            this.elements.homeScoreFinal.style.color = COLORS.green;
            this.elements.awayScoreFinal.style.color = '#fff';
        } else if (state.awayTeam.score > state.homeTeam.score) {
            this.elements.resultText.textContent = `${state.awayTeam.name} WINS`;
            this.elements.resultText.style.color = state.awayTeam.color;
            this.elements.awayScoreFinal.style.color = COLORS.green;
            this.elements.homeScoreFinal.style.color = '#fff';
        } else {
            this.elements.resultText.textContent = 'DRAW';
            this.elements.resultText.style.color = COLORS.orange;
            this.elements.homeScoreFinal.style.color = '#fff';
            this.elements.awayScoreFinal.style.color = '#fff';
        }
    },

    formatTime(seconds) {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    },

    updateClockHands(elapsedSeconds) {
        if (!this.elements.minuteHand || !this.elements.secondHand) return;

        const minutes = elapsedSeconds / 60;
        const seconds = elapsedSeconds % 60;

        // Calculate angles (0 degrees = 12 o'clock, clockwise)
        // For a 45-minute clock face: 45 minutes = 360 degrees
        // So each minute = 8 degrees (360 / 45)
        const minuteAngle = (minutes / 45) * 360;
        const secondAngle = (seconds / 60) * 360;

        // Apply rotation
        this.elements.minuteHand.style.transform = `rotate(${minuteAngle}deg)`;
        this.elements.secondHand.style.transform = `rotate(${secondAngle}deg)`;
    }
};

// ===== Initialization =====
let manager;

document.addEventListener('DOMContentLoaded', () => {
    manager = new MatchManager();
    UI.init();
    manager.render();

    // Register service worker for PWA
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('service-worker.js')
            .then(reg => console.log('Service Worker registered:', reg))
            .catch(err => console.log('Service Worker registration failed:', err));
    }
});
